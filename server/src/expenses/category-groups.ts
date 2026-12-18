import type { UserLocale } from '../repositories/ports.js';
import { presetEntry, presetKeyForName } from './presets.js';

/**
 * MUT-2136 (ADR-647): the groups a category picker shows its categories under, as server data so the portal, the phone
 * and local mode show the same headers. A closed list: a stored `groupKey` outside it reads as `other`. Not expense
 * groups (MUT-267, `groups.ts`), which are date ranges of expenses.
 *
 * Order (Basel, 2026-12-18): the general groups first, then the specific ones a template brings, Other last. A future
 * template's group joins the specific ones, so the general order never moves. Icons are on group headers only; every
 * key names an icon in the custom icon set (Claude Design brief MUT-1402-category-groups).
 */
export const CATEGORY_GROUP_KEYS = ['workplace', 'workers', 'vehicles', 'tech', 'fees', 'marketing', 'wholesale', 'services', 'animals', 'upkeep', 'other'] as const;
export type CategoryGroupKey = (typeof CATEGORY_GROUP_KEYS)[number];

export interface CategoryGroup {
  key: CategoryGroupKey;
  kind: 'general' | 'specific';
  /** 1-based display order. */
  order: number;
  icon: string;
  name: { en: string; ar: string; he: string };
}

const GROUPS: Record<CategoryGroupKey, Omit<CategoryGroup, 'key' | 'order'>> = {
  workplace: { kind: 'general', icon: 'workplace', name: { en: 'Workplace', ar: 'مكان العمل', he: 'מקום העבודה' } },
  workers: { kind: 'general', icon: 'employees', name: { en: 'Workers', ar: 'الموظفون', he: 'עובדים' } },
  vehicles: { kind: 'general', icon: 'truck', name: { en: 'Vehicles & transport', ar: 'المركبات والنقل', he: 'רכב והובלה' } },
  tech: { kind: 'general', icon: 'devices', name: { en: 'Tech', ar: 'أجهزة وبرامج', he: 'טכנולוגיה' } },
  fees: { kind: 'general', icon: 'fees', name: { en: 'Fees & insurance', ar: 'رسوم وتأمين', he: 'עמלות וביטוח' } },
  marketing: { kind: 'general', icon: 'megaphone', name: { en: 'Marketing', ar: 'التسويق', he: 'שיווק' } },
  wholesale: { kind: 'specific', icon: 'boxes', name: { en: 'Wholesale', ar: 'تجارة الجملة', he: 'סיטונאות' } },
  services: { kind: 'specific', icon: 'briefcase', name: { en: 'Services', ar: 'خدمات', he: 'שירותים' } },
  animals: { kind: 'specific', icon: 'animals', name: { en: 'Animals', ar: 'المواشي', he: 'בעלי חיים' } },
  upkeep: { kind: 'specific', icon: 'tools', name: { en: 'Farm upkeep', ar: 'صيانة المزرعة', he: 'אחזקת המשק' } },
  other: { kind: 'general', icon: 'tag', name: { en: 'Other', ar: 'أخرى', he: 'אחר' } },
};

export const CATEGORY_GROUPS: readonly CategoryGroup[] = CATEGORY_GROUP_KEYS.map((key, i) => ({ key, order: i + 1, ...GROUPS[key] }));

export function isCategoryGroupKey(value: string | null | undefined): value is CategoryGroupKey {
  return value != null && (CATEGORY_GROUP_KEYS as readonly string[]).includes(value);
}

/** A category's group and icon as every response shows them: what is stored, else its preset entry's, else Other's. */
export function resolveGroupAndIcon(category: { name: string; groupKey: string | null; iconKey: string | null }, lang: UserLocale): { group: { key: CategoryGroupKey; order: number; name: string }; icon: string } {
  const presetKey = presetKeyForName(category.name);
  const key: CategoryGroupKey = isCategoryGroupKey(category.groupKey) ? category.groupKey : ((presetKey && presetEntry(presetKey)?.group) ?? 'other');
  const group = CATEGORY_GROUPS.find((g) => g.key === key)!;
  return { group: { key, order: group.order, name: group.name[lang] }, icon: category.iconKey ?? group.icon };
}
