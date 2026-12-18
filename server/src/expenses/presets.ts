import type { ExpenseCategoryInput, ProfileType, UserLocale } from '../repositories/ports.js';
import { categoryNameKey } from './names.js';
import type { ProfileWriter } from '../auth/writability.js';
import type { CategoryGroupKey } from './category-groups.js';

/**
 * Expense category presets (MUT-42 D2). The server holds the only copy since the offline app retired (MUT-445,
 * ADR-203). MUT-2136: every business entry names its group (`category-groups.ts`); the template-only entries
 * (wholesale, services, farm) are offered through `templates.ts`, never seeded.
 *
 * A hosted profile's first category list seeds one of them in the signed-in
 * user's language: law-firm (general plus legal and accounting costs) where
 * Malafat is the writer of record, personal on
 * a PERSONAL profile (MUT-120's, or one a person created as personal, MUT-182),
 * general on a BUSINESS one or any other firm.
 */
export interface CategoryTemplate {
  /** MUT-464: the entry's identity across languages and presets ("Other" is `other` everywhere). Never stored. */
  key: string;
  name: string;
  nameAr: string;
  /** MUT-684: the Hebrew name (docs/i18n/he-glossary.md). */
  nameHe: string;
  color: string;
  /** MUT-2136: the group a business entry shows under (`CATEGORY_GROUPS`); absent on personal entries (Other). */
  group?: CategoryGroupKey;
}

export const GENERAL_PRESET: readonly CategoryTemplate[] = [
  { key: 'office_rent', name: 'Office Rent', nameAr: 'إيجار المكتب', nameHe: 'שכירות משרד', color: '#6366f1', group: 'workplace' },
  { key: 'utilities', name: 'Utilities', nameAr: 'المرافق', nameHe: 'שירותי תשתית', color: '#8b5cf6', group: 'workplace' },
  { key: 'software_subscriptions', name: 'Software & Subscriptions', nameAr: 'البرمجيات والاشتراكات', nameHe: 'תוכנות ומנויים', color: '#3b82f6', group: 'tech' },
  { key: 'ai_services', name: 'AI Services', nameAr: 'خدمات الذكاء الاصطناعي', nameHe: 'שירותי בינה מלאכותית', color: '#06b6d4', group: 'tech' },
  { key: 'cloud_hosting', name: 'Cloud & Hosting', nameAr: 'الاستضافة والسحابة', nameHe: 'ענן ואחסון', color: '#0ea5e9', group: 'tech' },
  { key: 'communication', name: 'Communication', nameAr: 'الاتصالات', nameHe: 'תקשורת', color: '#10b981', group: 'tech' },
  { key: 'marketing_ads', name: 'Marketing & Ads', nameAr: 'التسويق والإعلانات', nameHe: 'שיווק ופרסום', color: '#f59e0b', group: 'marketing' },
  { key: 'travel_transport', name: 'Travel & Transport', nameAr: 'السفر والمواصلات', nameHe: 'נסיעות ותחבורה', color: '#ef4444', group: 'vehicles' },
  { key: 'equipment_hardware', name: 'Equipment & Hardware', nameAr: 'المعدات والأجهزة', nameHe: 'ציוד וחומרה', color: '#ec4899', group: 'tech' },
  { key: 'professional_services', name: 'Professional Services', nameAr: 'الخدمات المهنية', nameHe: 'שירותים מקצועיים', color: '#14b8a6', group: 'fees' },
  { key: 'insurance', name: 'Insurance', nameAr: 'التأمين', nameHe: 'ביטוח', color: '#f97316', group: 'fees' },
  { key: 'bank_fees', name: 'Bank Fees', nameAr: 'رسوم بنكية', nameHe: 'עמלות בנק', color: '#64748b', group: 'fees' },
  { key: 'taxes_licenses', name: 'Taxes & Licenses', nameAr: 'الضرائب والتراخيص', nameHe: 'מסים ורישיונות', color: '#a855f7', group: 'fees' },
  { key: 'office_supplies', name: 'Office Supplies', nameAr: 'مستلزمات المكتب', nameHe: 'ציוד משרדי', color: '#22c55e', group: 'workplace' },
  { key: 'salaries', name: 'Salaries', nameAr: 'رواتب وأجور', nameHe: 'שכר', color: '#64748b', group: 'workers' },
  { key: 'employee_expenses', name: 'Employee Expenses', nameAr: 'مصاريف الموظفين', nameHe: 'הוצאות עובדים', color: '#0d9488', group: 'workers' },
  { key: 'other', name: 'Other', nameAr: 'أخرى', nameHe: 'אחר', color: '#78716c', group: 'other' },
];

/**
 * A Malafat-connected firm's list. Malafat serves law and accounting firms, so
 * it is the general business list with the costs only such a firm has added
 * before "Other" (Basel, 2026-10-22). Most of a firm's spending is ordinary
 * business spending; the old legal-only list had no utilities, software,
 * bank fees or taxes.
 */
export const LAW_FIRM_PRESET: readonly CategoryTemplate[] = [
  { key: 'office_rent', name: 'Office Rent', nameAr: 'إيجار المكتب', nameHe: 'שכירות משרד', color: '#6366f1', group: 'workplace' },
  { key: 'utilities', name: 'Utilities', nameAr: 'المرافق', nameHe: 'שירותי תשתית', color: '#8b5cf6', group: 'workplace' },
  { key: 'software_subscriptions', name: 'Software & Subscriptions', nameAr: 'البرمجيات والاشتراكات', nameHe: 'תוכנות ומנויים', color: '#3b82f6', group: 'tech' },
  { key: 'ai_services', name: 'AI Services', nameAr: 'خدمات الذكاء الاصطناعي', nameHe: 'שירותי בינה מלאכותית', color: '#06b6d4', group: 'tech' },
  { key: 'cloud_hosting', name: 'Cloud & Hosting', nameAr: 'الاستضافة والسحابة', nameHe: 'ענן ואחסון', color: '#0ea5e9', group: 'tech' },
  { key: 'communication', name: 'Communication', nameAr: 'الاتصالات', nameHe: 'תקשורת', color: '#10b981', group: 'tech' },
  { key: 'marketing_ads', name: 'Marketing & Ads', nameAr: 'التسويق والإعلانات', nameHe: 'שיווק ופרסום', color: '#f59e0b', group: 'marketing' },
  { key: 'travel_transport', name: 'Travel & Transport', nameAr: 'السفر والمواصلات', nameHe: 'נסיעות ותחבורה', color: '#ef4444', group: 'vehicles' },
  { key: 'equipment_hardware', name: 'Equipment & Hardware', nameAr: 'المعدات والأجهزة', nameHe: 'ציוד וחומרה', color: '#ec4899', group: 'tech' },
  { key: 'professional_services', name: 'Professional Services', nameAr: 'الخدمات المهنية', nameHe: 'שירותים מקצועיים', color: '#14b8a6', group: 'fees' },
  { key: 'insurance', name: 'Insurance', nameAr: 'التأمين', nameHe: 'ביטוח', color: '#f97316', group: 'fees' },
  { key: 'bank_fees', name: 'Bank Fees', nameAr: 'رسوم بنكية', nameHe: 'עמלות בנק', color: '#64748b', group: 'fees' },
  { key: 'taxes_licenses', name: 'Taxes & Licenses', nameAr: 'الضرائب والتراخيص', nameHe: 'מסים ורישיונות', color: '#a855f7', group: 'fees' },
  { key: 'office_supplies', name: 'Office Supplies', nameAr: 'مستلزمات المكتب', nameHe: 'ציוד משרדי', color: '#22c55e', group: 'workplace' },
  { key: 'salaries', name: 'Salaries', nameAr: 'رواتب وأجور', nameHe: 'שכר', color: '#64748b', group: 'workers' },
  { key: 'employee_expenses', name: 'Employee Expenses', nameAr: 'مصاريف الموظفين', nameHe: 'הוצאות עובדים', color: '#0d9488', group: 'workers' },
  { key: 'court_filing_fees', name: 'Court & Filing Fees', nameAr: 'رسوم المحاكم والتسجيل', nameHe: 'אגרות בית משפט והגשה', color: '#b45309', group: 'services' },
  { key: 'notary_service_fees', name: 'Notary & Service Fees', nameAr: 'رسوم الكاتب العدل والتبليغ', nameHe: 'אגרות נוטריון והמצאת מסמכים', color: '#0f766e', group: 'services' },
  { key: 'experts_translation', name: 'Experts & Translation', nameAr: 'الخبراء والترجمة', nameHe: 'מומחים ותרגום', color: '#be185d', group: 'services' },
  { key: 'professional_association_fees', name: 'Professional Association Fees', nameAr: 'رسوم النقابات المهنية', nameHe: 'דמי חבר בלשכה מקצועית', color: '#7c3aed', group: 'services' },
  { key: 'professional_liability_insurance', name: 'Professional Liability Insurance', nameAr: 'تأمين المسؤولية المهنية', nameHe: 'ביטוח אחריות מקצועית', color: '#dc2626', group: 'services' },
  { key: 'continuing_professional_education', name: 'Continuing Professional Education', nameAr: 'التعليم المهني المستمر', nameHe: 'השתלמות מקצועית', color: '#4f46e5', group: 'services' },
  { key: 'other', name: 'Other', nameAr: 'أخرى', nameHe: 'אחר', color: '#78716c', group: 'other' },
];

/**
 * MUT-2136: entries only a template adds (`templates.ts`), never seeded. Words approved by Basel (Review Desk
 * `text-MUT-2136`, 2026-12-18). The Services template reuses the law-firm list's association, liability and education
 * entries, so a Malafat firm is never offered a twin of its own.
 */
export const WHOLESALE_ENTRIES: readonly CategoryTemplate[] = [
  { key: 'goods_for_resale', name: 'Goods for Resale', nameAr: 'بضاعة للبيع', nameHe: 'סחורה למכירה', color: '#2563eb', group: 'wholesale' },
  { key: 'freight_shipping', name: 'Freight & Shipping', nameAr: 'شحن البضائع', nameHe: 'הובלה ומשלוחים', color: '#0891b2', group: 'wholesale' },
  { key: 'warehouse_rent', name: 'Warehouse Rent', nameAr: 'إيجار مخزن', nameHe: 'שכירות מחסן', color: '#4f46e5', group: 'wholesale' },
  { key: 'packaging', name: 'Packaging', nameAr: 'تغليف', nameHe: 'אריזה', color: '#ca8a04', group: 'wholesale' },
  { key: 'customs_import_fees', name: 'Customs & Import Fees', nameAr: 'جمارك ورسوم استيراد', nameHe: 'מכס ואגרות יבוא', color: '#9333ea', group: 'wholesale' },
  { key: 'sales_commissions', name: 'Sales Commissions', nameAr: 'عمولات مبيعات', nameHe: 'עמלות מכירה', color: '#db2777', group: 'wholesale' },
];

export const SERVICES_ENTRIES: readonly CategoryTemplate[] = [
  ...LAW_FIRM_PRESET.filter((t) => ['professional_association_fees', 'professional_liability_insurance', 'continuing_professional_education'].includes(t.key)),
  { key: 'subcontractors_experts', name: 'Subcontractors & Experts', nameAr: 'مقاولون فرعيون وخبراء', nameHe: 'קבלני משנה ומומחים', color: '#0369a1', group: 'services' },
  { key: 'authority_fees', name: 'Fees to Authorities', nameAr: 'رسوم للجهات الرسمية', nameHe: 'אגרות לרשויות', color: '#a16207', group: 'services' },
];

/** Basel, 2026-12-18: a sheep farm; work clothes and workers' meals go in Employee Expenses. */
export const FARM_ENTRIES: readonly CategoryTemplate[] = [
  { key: 'livestock_purchases', name: 'Livestock Purchases', nameAr: 'شراء مواشي', nameHe: 'קניית בעלי חיים', color: '#92400e', group: 'animals' },
  { key: 'feed', name: 'Feed', nameAr: 'أعلاف', nameHe: 'מספוא', color: '#65a30d', group: 'animals' },
  { key: 'vet_medicine', name: 'Vet & Medicine', nameAr: 'بيطري وأدوية', nameHe: 'וטרינר ותרופות', color: '#e11d48', group: 'animals' },
  { key: 'breeding', name: 'Breeding', nameAr: 'تلقيح وتربية', nameHe: 'הרבעה', color: '#c026d3', group: 'animals' },
  { key: 'barn_supplies', name: 'Barn Supplies', nameAr: 'مستلزمات الحظيرة', nameHe: 'ציוד לדיר', color: '#a16207', group: 'animals' },
  { key: 'day_labour_contractors', name: 'Day Labour & Contractors', nameAr: 'عمّال يوميّون ومقاولون', nameHe: 'עבודות חוץ וקבלנים', color: '#0f766e', group: 'workers' },
  { key: 'trucking', name: 'Trucking', nameAr: 'نقل وشحن', nameHe: 'הובלות', color: '#b91c1c', group: 'vehicles' },
  { key: 'fuel', name: 'Fuel', nameAr: 'وقود', nameHe: 'דלק', color: '#ea580c', group: 'vehicles' },
  { key: 'vehicle_upkeep', name: 'Vehicle Upkeep', nameAr: 'صيانة المركبات', nameHe: 'אחזקת רכב', color: '#dc2626', group: 'vehicles' },
  { key: 'repairs_maintenance', name: 'Repairs & Maintenance', nameAr: 'صيانة وتصليحات', nameHe: 'אחזקה ותיקונים', color: '#57534e', group: 'upkeep' },
  { key: 'land_barn_rent', name: 'Land & Barn Rent', nameAr: 'إيجار أرض وحظيرة', nameHe: 'שכירות קרקע ומבנים', color: '#7c2d12', group: 'upkeep' },
  { key: 'hospitality', name: 'Hospitality', nameAr: 'ضيافة', nameHe: 'כיבודים', color: '#d97706', group: 'workplace' },
];

/**
 * MAL-1118: a person's day-to-day spending, not a business ledger. MAL-1137
 * dropped "Projects" — a freelance-ledger item that didn't belong here — for
 * Shopping, Communications & Internet and Health & Insurance.
 */
export const PERSONAL_PRESET: readonly CategoryTemplate[] = [
  { key: 'groceries', name: 'Groceries', nameAr: 'البقالة', nameHe: 'מצרכים', color: '#22c55e' },
  { key: 'transportation', name: 'Transportation', nameAr: 'المواصلات', nameHe: 'תחבורה', color: '#0ea5e9' },
  { key: 'car', name: 'Car', nameAr: 'السيارة', nameHe: 'רכב', color: '#ef4444' },
  { key: 'rent', name: 'Rent', nameAr: 'الإيجار', nameHe: 'שכר דירה', color: '#6366f1' },
  { key: 'shopping', name: 'Shopping', nameAr: 'التسوق', nameHe: 'קניות', color: '#f97316' },
  { key: 'communications_internet', name: 'Communications & Internet', nameAr: 'الاتصالات والإنترنت', nameHe: 'תקשורת ואינטרנט', color: '#3b82f6' },
  { key: 'health_insurance', name: 'Health & Insurance', nameAr: 'الصحة والتأمين', nameHe: 'בריאות וביטוח', color: '#d946ef' },
  { key: 'investments', name: 'Investments', nameAr: 'الاستثمارات', nameHe: 'השקעות', color: '#a855f7' },
  { key: 'leisure', name: 'Leisure', nameAr: 'الترفيه', nameHe: 'פנאי', color: '#f59e0b' },
  { key: 'gifts', name: 'Gifts', nameAr: 'الهدايا', nameHe: 'מתנות', color: '#ec4899' },
  { key: 'supplies', name: 'Supplies', nameAr: 'المستلزمات', nameHe: 'צרכי בית', color: '#14b8a6' },
  { key: 'other', name: 'Other', nameAr: 'أخرى', nameHe: 'אחר', color: '#78716c' },
];

/** MUT-684: a template's name in `locale`. */
function nameFor(t: CategoryTemplate, locale: UserLocale): string {
  return locale === 'ar' ? t.nameAr : locale === 'he' ? t.nameHe : t.name;
}

export type PresetName = 'lawFirm' | 'personal' | 'general';

const PRESETS: Record<PresetName, readonly CategoryTemplate[]> = { lawFirm: LAW_FIRM_PRESET, personal: PERSONAL_PRESET, general: GENERAL_PRESET };

/**
 * The profile's type picks the preset (MUT-182): PERSONAL — the MUT-120
 * profile, or one a person created as personal — gets the personal preset;
 * BUSINESS and every operator firm (type null) get the general one. Not "no
 * Malafat link" (ADR-066): a firm without one keeps the general preset, and
 * Malafat as writer of record wins over everything.
 */
export function presetFor(profile: { writerOfRecord: ProfileWriter; profileType: ProfileType | null }, locale: UserLocale): { preset: PresetName; categories: ExpenseCategoryInput[] } {
  const preset: PresetName = profile.writerOfRecord === 'MALAFAT' ? 'lawFirm' : profile.profileType === 'PERSONAL' ? 'personal' : 'general';
  return { preset, categories: PRESETS[preset].map((t) => ({ name: nameFor(t, locale), color: t.color })) };
}

/**
 * MUT-464 D5: names profiles were seeded with before a list changed. They are recognised so those categories follow
 * the viewer's language too, and never seeded again: the Malafat firm's legal-only list (replaced in ac9c6be6) and the
 * personal "Projects" (MAL-1137). Changing a live template's wording means moving the old pair here under the same key.
 */
export const RETIRED_TEMPLATES: readonly CategoryTemplate[] = [
  { key: 'legal_research_tools', name: 'Legal Research Tools', nameAr: 'أدوات البحث القانوني', nameHe: 'כלי מחקר משפטי', color: '#3b82f6' },
  { key: 'case_management_software', name: 'Case Management Software', nameAr: 'برنامج إدارة القضايا', nameHe: 'תוכנת ניהול תיקים', color: '#06b6d4' },
  { key: 'bar_association_fees', name: 'Bar Association Fees', nameAr: 'رسوم نقابة المحامين', nameHe: 'דמי לשכת עורכי הדין', color: '#a855f7' },
  { key: 'continuing_legal_education', name: 'Continuing Legal Education', nameAr: 'التعليم القانوني المستمر', nameHe: 'השתלמות משפטית', color: '#8b5cf6' },
  { key: 'court_filing', name: 'Court Filing Fees', nameAr: 'رسوم تقديم المحكمة', nameHe: 'אגרות הגשה לבית משפט', color: '#f97316' },
  { key: 'process_service', name: 'Process Service', nameAr: 'خدمة الإجراءات', nameHe: 'המצאת מסמכים', color: '#14b8a6' },
  { key: 'expert_witnesses', name: 'Expert Witnesses', nameAr: 'الشهود الخبراء', nameHe: 'עדי מומחה', color: '#ec4899' },
  { key: 'document_management', name: 'Document Management', nameAr: 'إدارة المستندات', nameHe: 'ניהול מסמכים', color: '#10b981' },
  { key: 'client_entertainment', name: 'Client Entertainment', nameAr: 'ضيافة الزبائن', nameHe: 'אירוח לקוחות', color: '#f59e0b' },
  { key: 'travel_expenses', name: 'Travel Expenses', nameAr: 'مصاريف السفر', nameHe: 'הוצאות נסיעה', color: '#0ea5e9' },
  { key: 'projects', name: 'Projects', nameAr: 'المشاريع', nameHe: 'פרויקטים', color: '#3b82f6' },
  // MUT-2136: Salaries' Arabic until Basel approved رواتب وأجور (2026-12-18); stored rows and payslip matching still find it.
  { key: 'salaries', name: 'Salaries', nameAr: 'معاشات', nameHe: 'שכר', color: '#64748b' },
];

/** Live entries first, so a key shows its current wording; a retired wording only adds names that resolve to it. */
const NAMES_BY_KEY = new Map<string, { en: string; ar: string; he: string }>();
const KEY_BY_NAME_KEY = new Map<string, string>();
const NAME_KEYS_BY_KEY = new Map<string, Set<string>>();
const ENTRY_BY_KEY = new Map<string, CategoryTemplate>();
for (const t of [...GENERAL_PRESET, ...LAW_FIRM_PRESET, ...WHOLESALE_ENTRIES, ...SERVICES_ENTRIES, ...FARM_ENTRIES, ...PERSONAL_PRESET, ...RETIRED_TEMPLATES]) {
  if (!NAMES_BY_KEY.has(t.key)) NAMES_BY_KEY.set(t.key, { en: t.name, ar: t.nameAr, he: t.nameHe });
  if (!ENTRY_BY_KEY.has(t.key)) ENTRY_BY_KEY.set(t.key, t);
  KEY_BY_NAME_KEY.set(categoryNameKey(t.name), t.key);
  KEY_BY_NAME_KEY.set(categoryNameKey(t.nameAr), t.key);
  KEY_BY_NAME_KEY.set(categoryNameKey(t.nameHe), t.key);
  NAME_KEYS_BY_KEY.set(t.key, new Set([...(NAME_KEYS_BY_KEY.get(t.key) ?? []), categoryNameKey(t.name), categoryNameKey(t.nameAr), categoryNameKey(t.nameHe)]));
}

/**
 * MUT-464: every `nameKey` a category that is this preset entry can have (both languages, retired wordings too). The
 * stores refuse a second category with one of them, so "Rent" can't sit next to a seeded "الإيجار".
 */
export function presetNameKeys(key: string): string[] {
  return [...(NAME_KEYS_BY_KEY.get(key) ?? [])];
}

/** MUT-2138: every name of a seeded category in the three languages (what a picker's search matches); empty for a typed name. */
export function presetNamesOf(storedName: string): string[] {
  const key = presetKeyForName(storedName);
  const names = key === null ? undefined : NAMES_BY_KEY.get(key);
  return names ? [...new Set([names.ar, names.en, names.he])] : [];
}

/** MUT-2136: the live entry for a preset key (its current names, colour and group); undefined for an unknown key. */
export function presetEntry(key: string): CategoryTemplate | undefined {
  return ENTRY_BY_KEY.get(key);
}

/** MUT-2136: a preset entry as a new category in `locale`, as seeding writes it. */
export function presetInput(t: CategoryTemplate, locale: UserLocale): ExpenseCategoryInput {
  return { name: nameFor(t, locale), color: t.color };
}

/** MUT-464: the preset entry a stored category name is, in either language; null for a name a person typed. */
export function presetKeyForName(name: string): string | null {
  return KEY_BY_NAME_KEY.get(categoryNameKey(name)) ?? null;
}

/** MUT-589: one stored category name as `lang` reads it: a seeded name in that language, a typed one as typed. */
export function categoryNameIn(name: string, lang: UserLocale): string {
  const key = presetKeyForName(name);
  const names = key === null ? undefined : NAMES_BY_KEY.get(key);
  return names ? names[lang] : name;
}

/**
 * MUT-464: categories as the viewer reads them. A seeded name shows in `lang`; a typed one as typed. When two rows
 * are the same entry (an "Other" next to an "أخرى" from before the cross-language check), only the oldest follows the
 * language and carries `presetKey`, so the list never shows one name twice. Order is kept.
 */
export function displayCategoryNames<T extends { id: string; name: string; createdAt: Date }>(rows: readonly T[], lang: UserLocale): Array<T & { presetKey: string | null }> {
  const holders = new Map<string, T>();
  for (const row of rows) {
    const key = presetKeyForName(row.name);
    if (key === null) continue;
    const held = holders.get(key);
    if (!held || row.createdAt < held.createdAt || (row.createdAt.getTime() === held.createdAt.getTime() && row.id < held.id)) holders.set(key, row);
  }
  return rows.map((row) => {
    const key = presetKeyForName(row.name);
    if (key === null || holders.get(key) !== row) return { ...row, presetKey: null };
    const names = NAMES_BY_KEY.get(key)!;
    return { ...row, name: names[lang], presetKey: key };
  });
}
