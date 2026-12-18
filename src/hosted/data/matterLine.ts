/**
 * MUT-1899 (wireframe C, Basel 2026-12-18): the matter on an income entry of a Malafat-synced profile whose money MTB3A
 * owns. Matters are Malafat's; every client has a General one. With one matter the field is a quiet line
 * («Matter: General · Change», preselected); with several it is the full field; with none it is not there. Pure.
 */
export type MatterLineMode = 'none' | 'quiet' | 'field';

export interface MatterLineState {
  mode: MatterLineMode;
  /** The matter to preselect when the person has chosen none: the only one the client has. */
  preselect: string | null;
}

export function matterLineOf(matterIds: readonly string[], chosen: string, opened: boolean): MatterLineState {
  if (matterIds.length === 0) return { mode: 'none', preselect: null };
  const only = matterIds.length === 1 ? (matterIds[0] ?? null) : null;
  if (matterIds.length > 1 || opened) return { mode: 'field', preselect: null };
  return { mode: 'quiet', preselect: chosen ? null : only };
}
