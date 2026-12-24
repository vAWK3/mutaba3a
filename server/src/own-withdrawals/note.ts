import type { OwnWithdrawalRecord } from '../repositories/ports.js';

/** MUT-2452: a business's records file never carries a note its owner wrote on their You. Changes the row it is given. */
export function withoutYouNote(row: OwnWithdrawalRecord): void {
  if (row.noteFrom === 'YOU') Object.assign(row, { note: null, noteFrom: null });
}
