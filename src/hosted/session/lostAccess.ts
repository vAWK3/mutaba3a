import { create } from 'zustand';

/**
 * MUT-373 (design review DR3), BAR-69: someone removed while working on a profile is told what happened instead of
 * meeting a bare "This profile isn't available". The shell remembers the profile open in this tab; when `/v1/me` stops
 * listing it, ProfileLayout shows the removed-from-team screen. A deep link to a profile the person never had open
 * still gets the plain unavailable screen. Reset on sign-out.
 */
interface LostAccessState {
  /** The profile last open in this tab, with its name as it was then. */
  open: { id: string; name: string } | null;
  /** BAR-69: a request was just refused with PROFILE_NOT_FOUND (a tap), as opposed to /v1/me's own re-read. */
  refusedAt: number | null;
  refused: () => void;
  remember: (id: string, name: string) => void;
  /** Leaving on purpose (DR4): no removed screen for a profile the person chose to leave. */
  forget: (id: string) => void;
  reset: () => void;
}

export const useLostAccess = create<LostAccessState>((set) => ({
  open: null,
  refusedAt: null,
  refused: () => set({ refusedAt: Date.now() }),
  remember: (id, name) => set((s) => (s.open?.id === id && s.open.name === name ? s : { open: { id, name } })),
  forget: (id) => set((s) => (s.open?.id === id ? { open: null } : s)),
  reset: () => set({ open: null, refusedAt: null }),
}));
