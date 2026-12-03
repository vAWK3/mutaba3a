import { MESSAGE_VARIABLES, isMessageVariable, type MessageValues, type MessageVariable } from './variables.js';

/** First strong isolate and pop directional isolate: a Latin name inside Arabic text can't flip the sentence. */
export const FSI = '⁨';
export const PDI = '⁩';

const TOKEN_WITH_LEAD = /(?:[ \t]*[,،][ \t]*|[ \t])?\{\{\s*([A-Za-z0-9_]*)\s*\}\}/g;
const BIDI_CONTROLS = /[⁦-⁩‪-‮‎‏]/g;

export interface Filled {
  text: string;
  /** The fixed variables the body uses that had no value, in order of first use. */
  missing: MessageVariable[];
}

/**
 * MUT-980: swaps the tokens of one body for one client's values. Pure.
 *
 * - A known token with a value becomes the value, isolated for bidi (FSI ... PDI). Direction marks inside a value are removed first.
 * - A known token with no (or an empty) value, and any unknown token, is dropped together with the one space, or the
 *   comma (, or «،») and spaces, in front of it. It never leaves `{{ }}` behind; a leftover `{{` or `}}` is removed.
 * - `missing` lists the known variables that were dropped. Unknown names are dropped silently (save refuses them).
 */
export function fill(body: string, values: MessageValues): Filled {
  const missing: MessageVariable[] = [];
  let text = body.replace(TOKEN_WITH_LEAD, (whole, name: string) => {
    if (isMessageVariable(name)) {
      const raw = values[name];
      const value = typeof raw === 'string' ? raw.replace(BIDI_CONTROLS, '').trim() : '';
      if (value.length > 0) return whole.slice(0, whole.indexOf('{{')) + FSI + value + PDI;
      if (!missing.includes(name)) missing.push(name);
    }
    return '';
  });
  text = text.replace(/\{\{|\}\}/g, '').replace(/^[ \t]+/, '');
  return { text, missing };
}

/** The variables a body uses, in fixed-list order (for the editor's chips and a template's summary). */
export function variablesUsed(body: string): MessageVariable[] {
  return MESSAGE_VARIABLES.filter((v) => new RegExp(`\\{\\{\\s*${v}\\s*\\}\\}`).test(body));
}
