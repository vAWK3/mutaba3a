import { presentSaveMoment, type SaveMomentRequest, type SaveMomentResult } from './saveMomentStore';

/**
 * MUT-628: what a drawer calls instead of awaiting its create mutation. The request is held while the save
 * confirmation counts down (see `presentSaveMoment` and `HeldCreate`), so Undo cancels before anything is sent, and
 * a closed or reloaded tab still sends it (keepalive on `pagehide`).
 */
export function useHeldCreate() {
  return <T,>(request: SaveMomentRequest<T>): Promise<SaveMomentResult<T>> => presentSaveMoment(request);
}
