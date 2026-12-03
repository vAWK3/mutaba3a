import startersFile from './starters.json' with { type: 'json' };
import type { MessageLocale } from './variables.js';

/** MUT-979: the ready-made templates the server seeds from (copy signed off by Basel; the Meta versions are for the WhatsApp epic). */
export interface Starter {
  key: string;
  name: Record<MessageLocale, string>;
  bodies: Record<MessageLocale, string>;
  meta: {
    category: 'UTILITY';
    categoryNote: string;
    bodies: Record<MessageLocale, string>;
    variables: string[];
    manualVariables?: string[];
    sampleValues: Record<MessageLocale, string[]>;
  };
}

export const STARTERS: readonly Starter[] = startersFile as Starter[];

export function starterByKey(key: string): Starter | null {
  return STARTERS.find((s) => s.key === key) ?? null;
}
