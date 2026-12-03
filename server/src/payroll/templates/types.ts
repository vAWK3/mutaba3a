import type { ChecklistGroup } from '../../repositories/ports.js';

/** The three languages a checklist item is named in (ADR-354: the portal's ar, en, he). */
export interface ItemNames {
  ar: string;
  en: string;
  he: string;
}

export interface ChecklistTemplateItem {
  /** Stable for ever: rows store it, and a later version never renames it. */
  key: string;
  group: ChecklistGroup;
  required: boolean;
  sortOrder: number;
  names: ItemNames;
}

/** MUT-992: a country's employee document checklist, as code (a later version never rewrites items already copied). */
export interface ChecklistTemplate {
  jurisdiction: string;
  version: number;
  items: readonly ChecklistTemplateItem[];
}
