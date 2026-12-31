/** Exactly one copy of a document reads "מקור" (original); every later one reads "העתק" (copy). */
export type CopyLabel = 'ORIGINAL' | 'COPY';

export function copyLabel(copyIndex: number): CopyLabel {
  return copyIndex === 0 ? 'ORIGINAL' : 'COPY';
}

/** MUT-2800: what a produced copy was made as, where its place among the copies does not say. */
export type CopyKind = 'ORIGINAL' | 'COPY' | 'CERTIFIED_COPY';

/**
 * MUT-2800: what one produced copy is. The original is the copy the signed original was kept for (and any later handing
 * out of that same file); until one is kept, the first copy unless it was made as a copy.
 */
export function copyKindOf(copy: { copyIndex: number; mark?: CopyKind | null | undefined }, originalCopyIndex: number | null): CopyKind {
  if (copy.copyIndex === originalCopyIndex || copy.mark === 'ORIGINAL') return 'ORIGINAL';
  if (copy.mark) return copy.mark;
  return originalCopyIndex === null ? copyLabel(copy.copyIndex) : 'COPY';
}

/** A produced copy's request key replays (same copy, same mark) for the same person within this window only. */
export const COPY_REPLAY_MS = 24 * 60 * 60 * 1000;
