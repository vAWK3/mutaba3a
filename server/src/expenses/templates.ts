import { FARM_ENTRIES, GENERAL_PRESET, presetKeyForName, SERVICES_ENTRIES, WHOLESALE_ENTRIES, type CategoryTemplate } from './presets.js';

/**
 * MUT-2136 (ADR-647): templates by type of business, chosen by the person (setup's review step, or Suggested in
 * Categories) and never from the profile's line of business. A template is the general list plus its own entries, as
 * preset keys, so no name table is copied; `off` are general entries that don't fit it, offered for archiving.
 * Four for now (Basel, 2026-12-18): General business & retail, Wholesale, Services, Farm & livestock.
 */
export const TEMPLATE_KEYS = ['general', 'wholesale', 'services', 'farm_livestock'] as const;
export type TemplateKey = (typeof TEMPLATE_KEYS)[number];

interface Template {
  key: TemplateKey;
  name: { en: string; ar: string; he: string };
  own: readonly CategoryTemplate[];
  off: readonly string[];
}

export const TEMPLATES: readonly Template[] = [
  { key: 'general', name: { en: 'General business & retail', ar: 'تجارة عامة ومفرّق', he: 'עסק כללי וקמעונאות' }, own: [], off: [] },
  { key: 'wholesale', name: { en: 'Wholesale', ar: 'تجارة الجملة', he: 'סיטונאות' }, own: WHOLESALE_ENTRIES, off: ['ai_services', 'cloud_hosting'] },
  { key: 'services', name: { en: 'Services', ar: 'خدمات', he: 'שירותים' }, own: SERVICES_ENTRIES, off: [] },
  { key: 'farm_livestock', name: { en: 'Farm & livestock', ar: 'مزرعة ومواشي', he: 'חקלאות ובעלי חיים' }, own: FARM_ENTRIES, off: ['office_rent', 'ai_services', 'cloud_hosting'] },
];

/** The preset keys a template wants on a profile, in display order: the general list without its `off`, then its own. */
export function templateEntries(template: Template): string[] {
  return [...GENERAL_PRESET.filter((t) => !template.off.includes(t.key)).map((t) => t.key), ...template.own.map((t) => t.key)];
}

/** Every preset key some template may add: what offers/apply and review accept. */
export const OFFERABLE_KEYS: ReadonlySet<string> = new Set(TEMPLATES.flatMap(templateEntries));

export interface OfferCategory {
  id: string;
  name: string;
  archivedAt: Date | null;
}

export interface TemplateOffer {
  key: TemplateKey;
  /** Entries the profile has in no language and no wording, live or archived. */
  add: string[];
  /** Entries the profile has only archived: offered back as Restore, never as a twin. */
  restore: Array<{ presetKey: string; categoryId: string }>;
  /** The template's `off` entries the profile has live and no expense uses. */
  off: Array<{ presetKey: string; categoryId: string }>;
}

/**
 * What each template would change on a profile with these categories. Pure: the caller reads the categories (archived
 * too) and the expense counts once. Matched by preset key, so a Hebrew "שכר" or a stored "معاشات" counts as Salaries.
 */
export function offersFor(categories: readonly OfferCategory[], expenseCounts: Readonly<Record<string, number>>): TemplateOffer[] {
  const live = new Map<string, string>();
  const archived = new Map<string, string>();
  for (const c of categories) {
    const key = presetKeyForName(c.name);
    if (key === null) continue;
    const into = c.archivedAt === null ? live : archived;
    if (!into.has(key)) into.set(key, c.id);
  }
  return TEMPLATES.map((template) => {
    const add: string[] = [];
    const restore: TemplateOffer['restore'] = [];
    for (const presetKey of templateEntries(template)) {
      if (live.has(presetKey)) continue;
      const categoryId = archived.get(presetKey);
      if (categoryId) restore.push({ presetKey, categoryId });
      else add.push(presetKey);
    }
    const off = template.off.flatMap((presetKey) => {
      const categoryId = live.get(presetKey);
      return categoryId && !expenseCounts[categoryId] ? [{ presetKey, categoryId }] : [];
    });
    return { key: template.key, add, restore, off };
  });
}
