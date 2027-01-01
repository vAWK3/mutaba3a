import { ApiError } from '../api/client';

/**
 * MUT-2586: what came of "Confirm it's you" on the Barmajiyat page, for the screen that asked. Memory only: the server
 * keeps the confirmation itself (10 minutes, this session), and a reload simply asks again.
 */
export type ConfirmProblem = 'failed' | 'rateLimited' | 'unreachable';
let until = 0;
let problem: ConfirmProblem | null = null;

export function barmajiyatConfirmed(confirmedUntil: string): void {
  until = Date.parse(confirmedUntil);
  problem = null;
}
export function barmajiyatConfirmFailed(why: ConfirmProblem): void {
  until = 0;
  problem = why;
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
