import { useRouter } from '@tanstack/react-router';
import { create } from 'zustand';
import { omitShellOverlay } from '../../data/filters';
import { useMe } from '../../session/me';
import { isYouPath } from '../youRoutes';

/**
 * MUT-2540: where Back on a settings page goes: the page the person was on before it, filters included, whatever that
 * page was. Two areas have a Back: the person's Settings, and the pages of a profile's own settings (opened from
 * Business, from a form, from Settings). In memory only; a reload or a link opened cold falls back to the area's parent.
 */
export type BackArea = 'settings' | 'profile';

const pathOf = (href: string): string => href.split(/[?#]/)[0];

export function areaOf(pathname: string): BackArea | null {
  if (isYouPath(pathname)) return 'settings';
  const segments = pathname.split('/').filter(Boolean);
  return segments[0] === 'p' && segments[2] === 'profiles' ? 'profile' : null;
}

export interface CameFrom {
  last: string | null;
  from: Partial<Record<BackArea, string>>;
}

/** One move of the address. Entering an area remembers the page left; coming back from the other area does not (Back would go round in circles). */
export function moved(state: CameFrom, href: string): CameFrom {
  if (state.last === href) return state;
  const left = state.last;
  const area = areaOf(pathOf(href));
  if (area === null || left === null || areaOf(pathOf(left)) === area) return { ...state, last: href };
  const leftArea = areaOf(pathOf(left));
  const returning = leftArea !== null && state.from[leftArea] !== undefined && areaOf(pathOf(state.from[leftArea]!)) === area;
  return { last: href, from: returning ? state.from : { ...state.from, [area]: left } };
}

const useStore = create<CameFrom>(() => ({ last: null, from: {} }));

export const noteAddress = (href: string): void => useStore.setState((state) => moved(state, href));
export const resetCameFrom = (): void => useStore.setState({ last: null, from: {} });

export interface BackTarget {
  to: string;
  search?: Record<string, unknown>;
}

/** The page to go back to, or `fallback`: its filters kept, any drawer or menu it had open left closed. A profile the person no longer has is never offered. */
export function useCameFrom(area: BackArea, fallback: string): BackTarget {
  const { profiles } = useMe();
  const router = useRouter();
  const from = useStore((s) => s.from[area]);
  if (!from) return { to: fallback };
  const to = pathOf(from);
  const [, first, id] = to.split('/');
  if (first === 'p' && !profiles.some((profile) => profile.id === id)) return { to: fallback };
  const query = from.split('#')[0].split('?')[1];
  return query ? { to, search: omitShellOverlay(router.options.parseSearch!(`?${query}`) as Record<string, unknown>) } : { to };
}
