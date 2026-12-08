import { useEffect, useState } from 'react';
import { infiniteQueryOptions, useInfiniteQuery } from '@tanstack/react-query';
import { useMeOrNull } from '../session/me';
import { useIsLocalMode } from '../session/mode';
import { supportApi, type SupportThreadList } from './supportApi';
import './support.css';

/**
 * MUT-1384: whether the person sees the support desk, and the reply dot. The desk is an account's: signed out on this
 * device there is no `/v1/me` feature to read, so the signed-in doors stay hidden there (AC1).
 */

export const SUPPORT_KEY = ['support'] as const;
export const SUPPORT_THREADS_KEY = [...SUPPORT_KEY, 'threads'] as const;
export const supportThreadKey = (id: string) => [...SUPPORT_KEY, 'thread', id] as const;

/** AC13: an open thread asks again this often while its drawer is open (and on focus). */
export const THREAD_POLL_MS = 60_000;

export function useSupportEnabled(): boolean {
  const me = useMeOrNull();
  const local = useIsLocalMode();
  return !local && !!me?.user.features.includes('support');
}

export const supportThreadsQuery = infiniteQueryOptions({
  queryKey: SUPPORT_THREADS_KEY,
  queryFn: ({ pageParam, signal }) => supportApi.list(pageParam, signal),
  initialPageParam: null as string | null,
  getNextPageParam: (last: SupportThreadList) => last.nextCursor,
  retry: false,
});

export function useSupportThreads(enabled: boolean) {
  return useInfiniteQuery({ ...supportThreadsQuery, enabled });
}

/**
 * AC14: a team reply the person hasn't opened, from `/v1/me` `supportUnread` (MUT-1464, ADR-479): present only while
 * the desk is on, absent (read as none) otherwise. Opening a thread marks it seen and asks /v1/me again.
 */
export function useSupportUnread(): boolean {
  const me = useMeOrNull();
  const enabled = useSupportEnabled();
  return enabled && me?.supportUnread === true;
}

export type DotPhase = 'in' | 'out' | null;

/**
 * The dot's two moments (moments brief): it settles in once (200 ms, CSS) and, when cleared, fades for 150 ms before it
 * goes. Reduced motion shows and hides it at once (CSS).
 */
export const DOT_FADE_MS = 150;
export function useDotPhase(on: boolean): DotPhase {
  const [phase, setPhase] = useState<DotPhase>(on ? 'in' : null);
  const [was, setWas] = useState(on);
  if (on !== was) {
    setWas(on);
    setPhase(on ? 'in' : 'out');
  }
  useEffect(() => {
    if (phase !== 'out') return;
    const timer = window.setTimeout(() => setPhase(null), DOT_FADE_MS);
    return () => window.clearTimeout(timer);
  }, [phase]);
  return phase;
}
