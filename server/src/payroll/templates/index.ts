import type { ChecklistGroup, NewChecklistItem } from '../../repositories/ports.js';
import { IL_CHECKLIST_V1 } from './il.js';
import type { ChecklistTemplate, ChecklistTemplateItem } from './types.js';

export type { ChecklistTemplate, ChecklistTemplateItem, ItemNames } from './types.js';

/** Every template ever published, by jurisdiction and version. A new version is added, never edited in place. */
const TEMPLATES: readonly ChecklistTemplate[] = [IL_CHECKLIST_V1];

/** The jurisdictions payroll serves in v1 (Israel only). */
export const PAYROLL_JURISDICTIONS = ['IL'] as const;
export type PayrollJurisdiction = (typeof PAYROLL_JURISDICTIONS)[number];

/** The version new employees get. */
export function currentTemplate(jurisdiction: string): ChecklistTemplate | null {
  const versions = TEMPLATES.filter((t) => t.jurisdiction === jurisdiction);
  return versions.reduce<ChecklistTemplate | null>((best, t) => (best === null || t.version > best.version ? t : best), null);
}

/** The template an item row was copied from (its names). */
export function templateOf(jurisdiction: string, version: number): ChecklistTemplate | null {
  return TEMPLATES.find((t) => t.jurisdiction === jurisdiction && t.version === version) ?? null;
}

/** The template item behind a row's key and version, or null for a key that version never had. */
export function templateItemOf(jurisdiction: string, version: number, key: string): ChecklistTemplateItem | null {
  return templateOf(jurisdiction, version)?.items.find((i) => i.key === key) ?? null;
}

/** The rows a group copies onto an employee. */
export function itemsToCopy(template: ChecklistTemplate, group: ChecklistGroup): NewChecklistItem[] {
  return template.items.filter((i) => i.group === group).map((i) => ({ group: i.group, itemKey: i.key, templateVersion: template.version, required: i.required, sortOrder: i.sortOrder }));
}
