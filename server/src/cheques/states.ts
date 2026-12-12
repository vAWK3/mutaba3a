import type { ChequeDirection, ChequeState } from '../repositories/ports.js';

/**
 * MUT-1443 (ADR-493): what may happen to a cheque, by direction. A pure table: the routes ask it before any write, the
 * stores re-check the state they read under their lock (and the version pins it), and the tests walk it exhaustively.
 *
 * RECEIVED: IN_HAND → DEPOSITED → CLEARED | BOUNCED (a bounce straight from IN_HAND too: the person may skip Deposit).
 * ISSUED:   ISSUED → CLEARED | RETURNED.
 * Deposit and clear move the state only (cash basis: the money was received or paid at handover, ADR-422), and so do their
 * undos (MUT-1825: no money moved, so no same-day limit; a clear remembers the state it came from). Bounce and
 * return reverse the payment; their undo, the same day only, restores it and the state before.
 */

export const CHEQUE_ACTIONS = ['deposit', 'undo-deposit', 'clear', 'undo-clear', 'bounce', 'undo-bounce', 'return', 'undo-return'] as const;
export type ChequeAction = (typeof CHEQUE_ACTIONS)[number];

const TABLE: Record<ChequeDirection, Partial<Record<ChequeAction, { from: readonly ChequeState[]; to: ChequeState | 'previous' }>>> = {
  RECEIVED: {
    deposit: { from: ['IN_HAND'], to: 'DEPOSITED' },
    'undo-deposit': { from: ['DEPOSITED'], to: 'IN_HAND' },
    clear: { from: ['IN_HAND', 'DEPOSITED'], to: 'CLEARED' },
    'undo-clear': { from: ['CLEARED'], to: 'previous' },
    bounce: { from: ['IN_HAND', 'DEPOSITED'], to: 'BOUNCED' },
    'undo-bounce': { from: ['BOUNCED'], to: 'previous' },
  },
  ISSUED: {
    clear: { from: ['ISSUED'], to: 'CLEARED' },
    'undo-clear': { from: ['CLEARED'], to: 'previous' },
    return: { from: ['ISSUED'], to: 'RETURNED' },
    'undo-return': { from: ['RETURNED'], to: 'previous' },
  },
};

/** The state a cheque starts in. */
export function initialState(direction: ChequeDirection): ChequeState {
  return direction === 'RECEIVED' ? 'IN_HAND' : 'ISSUED';
}

/**
 * The state `action` moves this cheque to, or null when it may not (409 CHEQUE_STATE). `previous` is the state an undo
 * returns to (stored on the bounce or return).
 */
export function nextState(direction: ChequeDirection, state: ChequeState, action: ChequeAction, previous: ChequeState | null): ChequeState | null {
  const row = TABLE[direction][action];
  if (!row || !row.from.includes(state)) return null;
  if (row.to !== 'previous') return row.to;
  // A row without its previous state (never written by a bounce or return) goes back to where a bounce or return starts from.
  return previous ?? (direction === 'RECEIVED' ? 'DEPOSITED' : 'ISSUED');
}

/** "To clear" is derived, never stored: RECEIVED still in hand or deposited, ISSUED not yet cleared or returned. */
export function isToClear(direction: ChequeDirection, state: ChequeState): boolean {
  return direction === 'RECEIVED' ? state === 'IN_HAND' || state === 'DEPOSITED' : state === 'ISSUED';
}

/** The states "to clear" covers, per direction (the stores' filter). */
export function toClearStates(direction: ChequeDirection): readonly ChequeState[] {
  return direction === 'RECEIVED' ? ['IN_HAND', 'DEPOSITED'] : ['ISSUED'];
}

/** A cheque's fields may be edited until it settles one way or the other. */
export function isEditable(state: ChequeState): boolean {
  return state === 'IN_HAND' || state === 'DEPOSITED' || state === 'ISSUED';
}
