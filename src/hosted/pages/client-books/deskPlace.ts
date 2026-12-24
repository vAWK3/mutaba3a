import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { create } from 'zustand';
import { parseDeskPlace, type DeskPlace, type DeskSearch } from '../../data/filters';
import { usePortalNav } from '../../session/features';
import { useMe } from '../../session/me';

/**
 * MUT-2543 (ADR-761): the desk never loses its place. The address holds the filters, the order, whose clients and the
 * tab, so reload and Back need nothing else. What the address can't hold (the tab to come back to from a book, how far
 * down the list was, and the search text, which can be a customer's name) is kept for this browser tab, under the
 * person's id, and dropped at sign-out. With the sidebar off nothing outlives the page, as before.
 */
export type DeskTab = 'partner' | 'fees' | 'invites';
interface Kept {
  owner: string | null;
  place: DeskPlace;
  /** The desk's tab a book was opened from; absent is Clients. */
  view?: DeskTab;
  text: string;
  /** How far down each list was, by tab. */
  scroll: Record<string, number>;
}
const KEY = 'mutaba3a-desk-place';
const nothing = (owner: string | null = null): Kept => ({ owner, place: {}, text: '', scroll: {} });

function stored(): Kept {
  try {
    const raw = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<Kept> | null;
    if (!raw || typeof raw.owner !== 'string') return nothing();
    const view = (['partner', 'fees', 'invites'] as const).find((key) => key === raw.view);
    return {
      owner: raw.owner,
      place: parseDeskPlace((raw.place ?? {}) as Record<string, unknown>),
      ...(view ? { view } : {}),
      text: typeof raw.text === 'string' ? raw.text : '',
      scroll: Object.fromEntries(Object.entries(raw.scroll ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === 'number')),
    };
  } catch {
    return nothing();
  }
}

const useKept = create<Kept>(() => stored());
/** What is kept for this person; another person's is never read. */
const keptFor = (owner: string): Kept => {
  const kept = useKept.getState();
  return kept.owner === owner ? kept : nothing(owner);
};

/** `lasting`: also survives the page and a reload (the sidebar is on). */
function keep(owner: string, patch: Partial<Omit<Kept, 'owner'>>, lasting: boolean): void {
  const next = { ...keptFor(owner), ...patch };
  useKept.setState(next, true);
  if (!lasting) return;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage blocked: this page's memory still holds it.
  }
}

/** Sign-out, or another person in this browser tab. */
export function forgetDeskPlace(): void {
  useKept.setState(nothing(), true);
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing was kept.
  }
}

const isSet = (place: DeskPlace) => Object.keys(place).length > 0;
const same = (a: DeskPlace, b: DeskPlace) => JSON.stringify(parseDeskPlace(a as never)) === JSON.stringify(parseDeskPlace(b as never));

/** The desk's place: the address's, else (a bare address: the sidebar, a back link) the one the person left. */
export function useDeskPlace(): { place: DeskPlace; setPlace: (patch: { [K in keyof DeskPlace]?: DeskPlace[K] | undefined }) => void } {
  const me = useMe();
  const owner = me.user.id;
  const lasting = usePortalNav();
  const search = useSearch({ strict: false }) as DeskSearch;
  const navigate = useNavigate();
  const kept = useKept((state) => (state.owner === owner ? state.place : undefined));
  const addressed = parseDeskPlace(search as Record<string, unknown>);
  const inAddress = isSet(addressed);
  const place: DeskPlace = inAddress ? addressed : (kept ?? {});
  const key = JSON.stringify(place);
  const write = useCallback((next: DeskPlace) => void navigate({ to: '/client-books', search: (prev: Record<string, unknown>) => ({ ...withoutPlace(prev), ...next }), replace: true, resetScroll: false } as never), [navigate]);

  useEffect(() => {
    const now = JSON.parse(key) as DeskPlace;
    if (!same(keptFor(owner).place, now)) keep(owner, { place: now }, lasting);
    if (!inAddress && isSet(now)) write(now);
  }, [key, inAddress, owner, lasting, write]);
  // With the sidebar off a filter ends with the page, as it always did
  useEffect(() => (lasting ? undefined : forgetDeskPlace), [lasting]);

  const setPlace = (patch: { [K in keyof DeskPlace]?: DeskPlace[K] | undefined }) => {
    const next = parseDeskPlace({ ...place, ...patch });
    keep(owner, { place: next }, lasting);
    write(next);
  };
  return { place, setPlace };
}

function withoutPlace(search: Record<string, unknown>): Record<string, unknown> {
  const rest = { ...search };
  for (const key of ['show', 'vatStatus', 'files', 'scope', 'sort', 'invites', 'inbox']) delete rest[key];
  return rest;
}

/** The desk says which of its tabs is open, so a book's way back returns to it. */
export function useKeepDeskTab(view: DeskTab | undefined, on: boolean): void {
  const owner = useMe().user.id;
  useEffect(() => {
    if (on && keptFor(owner).view !== view) keep(owner, { view }, true);
  }, [owner, view, on]);
}

/** Where a book, its details and its check go back to: the desk as the person left it. */
export function useDeskReturn(): DeskSearch {
  const owner = useMe().user.id;
  const on = usePortalNav();
  const kept = useKept();
  return on && kept.owner === owner ? { ...(kept.view ? { view: kept.view } : {}), ...kept.place } : {};
}

/** The search box's text, for this tab of the browser only. */
export function useKeptDeskText(): [string, (text: string) => void] {
  const owner = useMe().user.id;
  const on = usePortalNav();
  const [initial] = useState(() => (on ? keptFor(owner).text : ''));
  return [initial, (text) => on && keep(owner, { text }, true)];
}

/** Puts the list back where it was once its rows are there, and remembers where it is left. */
export function useKeptScroll(list: string, ready: boolean): void {
  const owner = useMe().user.id;
  const on = usePortalNav();
  useEffect(() => {
    if (!on || !ready) return undefined;
    let left: number | null = null;
    let settled = false;
    // After the router's own jump to the top of a new page
    const frame = requestAnimationFrame(() => {
      const top = keptFor(owner).scroll[list] ?? 0;
      if (top > 0) window.scrollTo(0, top);
      settled = true;
    });
    const onScroll = () => {
      if (settled) left = window.scrollY;
    };
    const save = () => {
      if (left !== null) keep(owner, { scroll: { ...keptFor(owner).scroll, [list]: left } }, true);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', save);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', save);
      save();
    };
  }, [list, ready, on, owner]);
}
