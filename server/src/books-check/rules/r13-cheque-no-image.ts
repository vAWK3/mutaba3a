import type { DraftFinding } from './draft.js';

/**
 * R13 (MUT-1422): a cheque record with no image. Dark until MUT-1443's cheque model is on this branch: there is no cheque
 * table to read, so the rule finds nothing. When the model lands its ticket gives the snapshot a `cheques` list and this
 * rule `ADD_CHEQUE_IMAGE` findings keyed `R13:c:<id>`.
 */
export function r13Findings(): DraftFinding[] {
  return [];
}
