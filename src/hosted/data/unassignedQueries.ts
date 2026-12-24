import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { create } from 'zustand';
import { api, type HostedProfile, type Schemas } from '../api/client';
import { usePortalNav } from '../session/features';
import { profileKey } from '../session/me';
import { useToast } from '../components/Toast';
import { useT } from '../../lib/i18n/core';
import { useReviewInbox } from './reviewQueries';
import { isSubmitter } from './roleAccess';

/**
 * MUT-2547 (epic MUT-2445, ADR-762): Unassigned, the files nobody recognised. Everything under one key, so a write on any
 * page refreshes the list and the sidebar's count together.
 */
export type Unassigned = Schemas['UnassignedList'];
export type UnassignedFile = Schemas['UnassignedItem'];
export type FileResult = Schemas['UnassignedResult'];
export type AssignTo = Schemas['UnassignedAssignTo'];
type Ref = { id: string; version: number };

const STALE_MS = 15_000;
/** The most files one call takes. */
const PER_CALL = 50;
export const unassignedKey = (profileId: string, ...rest: unknown[]) => profileKey(profileId, 'unassigned', ...rest);

/** Whether this person has Unassigned here: the sidebar and To review's inbox are on, on a business they keep the books of. */
export function useUnassignedPlace(profile: Pick<HostedProfile, 'business' | 'role'>): boolean {
  const nav = usePortalNav();
  return useReviewInbox() && nav && profile.business && !isSubmitter(profile);
}

export function useUnassigned(profileId: string) {
  return useQuery({ queryKey: unassignedKey(profileId, 'list'), queryFn: ({ signal }) => api.unassigned(profileId, signal), staleTime: STALE_MS });
}

/** The number beside the place: the server's, without the files whose Undo is still showing. */
export function useUnassignedCount(profileId: string, enabled: boolean): number {
  const on = useReviewInbox() && enabled;
  const total = useQuery({ queryKey: unassignedKey(profileId, 'count'), queryFn: ({ signal }) => api.unassignedCount(profileId, signal), enabled: on, staleTime: STALE_MS }).data?.total ?? 0;
  const held = useUnassignedState((s) => s.held[profileId]?.length ?? 0);
  return on ? Math.max(0, total - held) : 0;
}

/** What the last action left: how many went back to Waiting for you, how many stayed, or that nothing was sent. */
export interface Outcome {
  waiting: number;
  refused: number;
  failed: boolean;
}
interface State {
  /** By profile, the files that left the list while their Undo shows. In memory only: closing the tab leaves them where they were. */
  held: Record<string, readonly string[]>;
  /** Why a file stayed, by its id. */
  refusals: Record<string, FileResult>;
  outcome: Record<string, Outcome | undefined>;
}
/** Outside the page, so an action whose Undo is still showing finishes, and is reported, after the person has gone elsewhere. */
export const useUnassignedState = create<State>(() => ({ held: {}, refusals: {}, outcome: {} }));
export const resetUnassignedState = (): void => useUnassignedState.setState({ held: {}, refusals: {}, outcome: {} });

const NONE: readonly string[] = [];
export const useHeldFiles = (profileId: string): readonly string[] => useUnassignedState((s) => s.held[profileId] ?? NONE);

const hold = (profileId: string, ids: readonly string[]) =>
  useUnassignedState.setState((s) => ({
    held: { ...s.held, [profileId]: [...(s.held[profileId] ?? []), ...ids] },
    refusals: Object.fromEntries(Object.entries(s.refusals).filter(([id]) => !ids.includes(id))),
    outcome: { ...s.outcome, [profileId]: undefined },
  }));
const release = (profileId: string, ids: readonly string[]) => useUnassignedState.setState((s) => ({ held: { ...s.held, [profileId]: (s.held[profileId] ?? []).filter((id) => !ids.includes(id)) } }));

const newKey = () => crypto.randomUUID();
const refOf = ({ id, version }: Ref): Ref => ({ id, version });

/** One call per fifty files. A call that gets no answer stops the rest; the list is read again and shows what went through. */
async function inParts<T>(all: readonly T[], send: (part: T[]) => Promise<{ results: FileResult[] }>): Promise<FileResult[]> {
  const results: FileResult[] = [];
  for (let i = 0; i < all.length; i += PER_CALL) results.push(...(await send(all.slice(i, i + PER_CALL))).results);
  return results;
}

/** Many files, one press: some to people, some to another business. */
export interface Batch {
  assign?: ReadonlyArray<{ file: Ref; to: AssignTo }>;
  move?: ReadonlyArray<{ file: Ref; profileId: string }>;
  remove?: readonly Ref[];
}
export interface BatchResults {
  assigned: FileResult[];
  moved: FileResult[];
  removed: FileResult[];
}
const refusedOf = (results: readonly FileResult[]) => results.filter((r) => r.status === 'refused');

/**
 * Every action leaves the list at once and is sent when its Undo goes, as Delete does on To review. A file that is
 * refused comes back with its reason on the row; the others are done.
 */
export function useFileActions(profileId: string) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const t = useT();
  const { mutateAsync } = useMutation({
    mutationFn: async ({ assign = [], move = [], remove = [] }: Batch): Promise<BatchResults> => {
      const done: BatchResults = { assigned: [], moved: [], removed: [] };
      done.assigned = await inParts(assign, (part) => api.assignFiles(profileId, { items: part.map(({ file, to }) => ({ ...refOf(file), to })) }, newKey()));
      for (const target of new Set(move.map((m) => m.profileId))) {
        const items = move.filter((m) => m.profileId === target).map((m) => refOf(m.file));
        done.moved.push(...(await inParts(items, (part) => api.moveFiles(profileId, { items: part, profileId: target }, newKey()))));
      }
      done.removed = await inParts(remove.map(refOf), (part) => api.deleteFiles(profileId, { items: part }, newKey()));
      return done;
    },
  });

  return useCallback(
    (message: string, batch: Batch, onDone: (results: BatchResults) => void) => {
      const ids = [...(batch.assign ?? []).map((a) => a.file.id), ...(batch.move ?? []).map((m) => m.file.id), ...(batch.remove ?? []).map((f) => f.id)];
      if (ids.length === 0) return;
      let undone = false;
      hold(profileId, ids);
      const send = async () => {
        let outcome: Outcome = { waiting: 0, refused: 0, failed: true };
        let refusals: FileResult[] = [];
        try {
          const done = await mutateAsync(batch);
          const all = [...done.assigned, ...done.moved, ...done.removed];
          refusals = refusedOf(all);
          outcome = { waiting: all.filter((r) => r.status === 'waiting').length, refused: refusals.length, failed: false };
          onDone(done);
        } catch {
          // Told on the page: nothing that was not answered is taken as done
        }
        // Everything a file can turn into: Income, Expenses, Waiting for you, the counts, and another profile's own lists
        await queryClient.invalidateQueries({ queryKey: profileKey(profileId) });
        for (const target of new Set((batch.move ?? []).map((m) => m.profileId))) void queryClient.invalidateQueries({ queryKey: profileKey(target) });
        release(profileId, ids);
        useUnassignedState.setState((s) => ({ refusals: { ...s.refusals, ...Object.fromEntries(refusals.map((r) => [r.id, r])) }, outcome: { ...s.outcome, [profileId]: outcome.failed || outcome.waiting || outcome.refused ? outcome : undefined } }));
      };
      toast(message, {
        tone: 'info',
        motion: 'undo',
        action: {
          label: t('hosted.waiting.undo'),
          onAction: () => {
            undone = true;
            release(profileId, ids);
          },
        },
        onClose: () => {
          if (!undone) void send();
        },
      });
    },
    [profileId, mutateAsync, queryClient, toast, t],
  );
}

/** "I don't know this one" on Waiting for you, and its Undo. The answer has the version the file has now. */
export function useMarkUnknown(profileId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ file, unknown }: { file: Ref; unknown: boolean }): Promise<FileResult> => {
      const [result] = (await api.markUnassigned(profileId, { items: [refOf(file)], unknown }, newKey())).results;
      if (!result || result.status === 'refused') throw new Error(result?.reason ?? 'no answer');
      return result;
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: profileKey(profileId) }),
  });
}
