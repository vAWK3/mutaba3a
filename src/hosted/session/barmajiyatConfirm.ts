import { ApiError } from '../api/client';

/**
 * MUT-2586: what came of "Confirm it's you" on the Barmajiyat page, for the screen that asked. Memory only: the server
 * keeps the confirmation itself (10 minutes, this session), and a reload simply asks again.
 */
export type ConfirmProblem = 'failed' | 'rateLimited' | 'unreachable';
const WINDOW_MS = 10 * 60_000;
let until = 0;
let problem: ConfirmProblem | null = null;

/** Counted on this device's own clock, so a wrong clock never hides it; the server decides anyway. */
export function barmajiyatConfirmed(): void {
  until = Date.now() + WINDOW_MS;
  problem = null;
}
export function barmajiyatConfirmFailed(why: ConfirmProblem): void {
  until = 0;
  problem = why;
}
/** Said once: the screen has it, so opening it again later doesn't show an old failure. */
export function barmajiyatProblemShown(): void {
  problem = null;
}
export function dropBarmajiyatConfirm(): void {
  until = 0;
  problem = null;
}
export const isBarmajiyatConfirmed = (now: number = Date.now()): boolean => until > now;
export const barmajiyatConfirmProblem = (): ConfirmProblem | null => problem;

export function confirmProblemOf(error: unknown): ConfirmProblem {
  if (!(error instanceof ApiError)) return 'unreachable';
  if (error.status === 429) return 'rateLimited';
  return error.status >= 500 ? 'unreachable' : 'failed';
}
