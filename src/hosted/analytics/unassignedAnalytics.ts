import { trackPortal } from './portalAnalytics';

/** MUT-2547 (contract 2.270.0): Unassigned. Kinds and counts only; never a name, an amount, a number or an id. */
export type AssignWay = 'suggestion' | 'all_suggestions' | 'chosen' | 'new';
export const trackUnassignedOpened = (count: number, suggested: number) => void trackPortal('unassigned_opened', { count, suggested });
export const trackUnassignedMarked = (fileKind: 'receipt' | 'invoice_copy', undone: boolean) => void trackPortal('unassigned_marked', { file_kind: fileKind, undone });
export const trackFilesAssigned = (way: AssignWay, count: number, waiting: number, refused: number) => void trackPortal('unassigned_files_assigned', { way, count, waiting, refused });
export const trackFilesMoved = (way: Exclude<AssignWay, 'new'>, count: number, refused: number) => void trackPortal('unassigned_files_moved', { way, count, refused });
export const trackFilesDeleted = (count: number, refused: number) => void trackPortal('unassigned_files_deleted', { count, refused });
