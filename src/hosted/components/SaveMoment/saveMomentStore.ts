import { create } from 'zustand';
import { trackSaveMoment, type SaveMomentOutcome } from '../../analytics/portalAnalytics';
import { runAfterSave, runSaveConfirmed } from './afterSaveSlot';
import { HeldCreate, type HeldSend } from './heldCreate';

/**
 * MUT-628: the portal's save confirmation (MUT-627's behaviour, MUT-626's assets). One moment at a time: the drawer
 * hands over what the save will send (`present`), the overlay counts 6 s down, and the request goes out on Confirm or
 * when the time runs out. Undo sends nothing; the drawer is still open underneath with every field as it was.
 *
 * Lives outside React so a moment outlives the drawer that started it (a route change mid-countdown).
 */

export const COUNTDOWN_MS = 6000;
/** Done plays 1 s (the scene's done track, ANIMATION-SPEC section 7). */
export const DONE_BEAT_MS = 1000;
/** Then the screen fades back, 200 ms linear. */
export const LEAVE_MS = 200;
/** Undo plays the entrance backwards in 240 ms. */
export const UNDO_MS = 240;

export type SaveMomentKind = 'expense' | 'income';
export type SaveMomentPhase = 'countdown' | 'done' | 'undo';
export type SaveMomentTone = 'playful' | 'restrained';

export interface ActiveSaveMoment {
  token: number;
  kind: SaveMomentKind;
  /** The amount with its currency, already formatted for the person's language. */
  amount: string;
  profileName: string;
  profileId: string;
  tone: SaveMomentTone;
  phase: SaveMomentPhase;
  /** Date.now() when the countdown began, for the reduced-motion number. */
  startedAt: number;
}

export interface SaveMomentRequest<T> {
  kind: SaveMomentKind;
  amount: string;
  profileName: string;
  profileId: string;
  /** `profile.firm`: the restrained version. */
  firm: boolean;
  send: HeldSend<T>;
}

export type SaveMomentResult<T> = { outcome: 'saved'; value: T } | { outcome: 'undone' };

interface SaveMomentState {
  active: ActiveSaveMoment | null;
  confirm: () => void;
  undo: () => void;
}

interface Running {
  token: number;
  /** Drop the moment without sending or resolving anything (tests only). */
  dispose: () => void;
  confirm: () => void;
  undo: () => void;
}

let running: Running | null = null;
let nextToken = 1;

export const useSaveMoment = create<SaveMomentState>(() => ({
  active: null,
  confirm: () => running?.confirm(),
  undo: () => running?.undo(),
}));

/** True while a save confirmation is on screen, from the countdown through Done. The milestone queue waits on it. */
export function useSaveMomentActive(): boolean {
  return useSaveMoment((state) => state.active !== null);
}

function patch(token: number, change: Partial<ActiveSaveMoment> | null) {
  useSaveMoment.setState((state) => {
    if (!state.active || state.active.token !== token) return state;
    return { active: change === null ? null : { ...state.active, ...change } };
  });
}

/**
 * Show the confirmation for a save that has not been sent. Resolves `saved` once the request succeeded (the drawer
 * closes then, while Done finishes on top), `undone` after Undo, and rejects with the request's own error: the
 * overlay is gone by then, so the drawer shows it inline as it always did.
 */
export function presentSaveMoment<T>(request: SaveMomentRequest<T>): Promise<SaveMomentResult<T>> {
  if (running) return Promise.reject(new Error('A save confirmation is already open'));
  const token = nextToken++;
  const tone: SaveMomentTone = request.firm ? 'restrained' : 'playful';
  const { kind } = request;

  return new Promise<SaveMomentResult<T>>((resolve, reject) => {
    let finished = false;
    let beatOver = false;
    let settled = false;
    const timers: { countdown?: ReturnType<typeof setTimeout>; beat?: ReturnType<typeof setTimeout> } = {};

    // The tab is closing mid-countdown: the held request goes out by keepalive, and counts once, as backgrounded.
    const held = new HeldCreate<T>(request.send, () => trackSaveMoment(kind, 'backgrounded'));

    const close = () => {
      clearTimeout(timers.countdown);
      clearTimeout(timers.beat);
      if (running?.token === token) running = null;
      patch(token, null);
    };

    const closeAfterDone = () => {
      if (!beatOver || !settled) return;
      close();
      runAfterSave({ kind, profileId: request.profileId });
    };

    const finish = (how: Extract<SaveMomentOutcome, 'confirmed' | 'auto_confirmed'>) => {
      if (finished) return;
      finished = true;
      clearTimeout(timers.countdown);
      patch(token, { phase: 'done' });
      // MUT-1226 (plan §1.8): the moments slot is asked for at the confirm, not when the layer closes.
      runSaveConfirmed({ kind, profileId: request.profileId });
      timers.beat = setTimeout(() => {
        beatOver = true;
        closeAfterDone();
      }, DONE_BEAT_MS + LEAVE_MS);
      held.confirm().then(
        (value) => {
          // An undone or refused entry is never counted; one that reached the server is, once.
          trackSaveMoment(kind, how);
          settled = true;
          resolve({ outcome: 'saved', value });
          closeAfterDone();
        },
        (error: unknown) => {
          close();
          reject(error);
        },
      );
    };

    const undo = () => {
      if (finished || !held.cancel()) return;
      finished = true;
      clearTimeout(timers.countdown);
      patch(token, { phase: 'undo' });
      trackSaveMoment(kind, 'undone');
      timers.beat = setTimeout(() => {
        close();
        resolve({ outcome: 'undone' });
      }, UNDO_MS);
    };

    running = {
      token,
      confirm: () => finish('confirmed'),
      undo,
      dispose: () => {
        held.cancel();
        clearTimeout(timers.countdown);
        clearTimeout(timers.beat);
      },
    };
    held.start();
    useSaveMoment.setState({
      active: { token, kind, amount: request.amount, profileName: request.profileName, profileId: request.profileId, tone, phase: 'countdown', startedAt: Date.now() },
    });
    timers.countdown = setTimeout(() => finish('auto_confirmed'), COUNTDOWN_MS);
  });
}

/** Tests only: drop whatever is on screen. */
export function resetSaveMomentForTests(): void {
  running?.dispose();
  running = null;
  useSaveMoment.setState({ active: null });
}
