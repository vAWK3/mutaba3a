import type { LimitField } from '../../billing/plan-limits.js';
import type { PlanFeatures } from '../../billing/plans.js';
import type { Feature } from '../../features.js';
import type { IntegrationProvider } from '../../repositories/ports.js';
import { readsEntitlementsOnly } from '../partner-apps.js';

/**
 * MUT-1751 (ADR-519): the suite's one catalog. An item is something a business profile may have, by a key every app reads:
 * `mtb3a.*` is this product's own, derived from its plans, limits and grants as they resolve today; `legal.*`, `hr.*`,
 * `pos.*` and `docs.*` are the connected apps' (platform/partner-apps.ts `catalogNamespace`), and are on only by a stored entitlement.
 * No prices here (MUT-1748). A key that is not in the catalog grants nothing.
 */
export type CatalogApp = 'MTB3A' | IntegrationProvider;

export interface CatalogItem {
  /** Whose feature it is. */
  app: CatalogApp;
  kind: 'feature' | 'limit';
  /** The limits a stored entitlement may set. Empty: it is only on or off. */
  limits: readonly string[];
  /** Who may switch it on for a profile (MUT-1782). Empty: nobody; MTB3A derives it. */
  sellers: readonly CatalogApp[];
}

/** The plan features (PLAN_FEATURES), by key. */
export const PLAN_FEATURE_KEYS = { taxAuthority: 'mtb3a.tax_authority', payroll: 'mtb3a.payroll', booksCheck: 'mtb3a.books_check' } as const satisfies Record<keyof PlanFeatures, string>;

/** The plan limits (PLAN_LIMITS), by key; each answers `limits.max`. */
export const PLAN_LIMIT_KEYS = {
  businesses: 'mtb3a.businesses',
  partners: 'mtb3a.partners',
  members: 'mtb3a.members',
  employees: 'mtb3a.employees',
  documentsPerMonth: 'mtb3a.documents_per_month',
  scansPerMonth: 'mtb3a.scans_per_month',
  aiReadsPerMonth: 'mtb3a.ai_reads_per_month',
  aiReadsPerWeek: 'mtb3a.ai_reads_per_week',
  emailReceiptsPerMonth: 'mtb3a.email_receipts_per_month',
  accountantMessagesPerMonth: 'mtb3a.accountant_messages_per_month',
  documentSmsPerMonth: 'mtb3a.document_sms_per_month',
  savedItemsMax: 'mtb3a.saved_items',
  budgetLinesMax: 'mtb3a.budget_lines',
  budgetYears: 'mtb3a.budget_years',
} as const satisfies Record<LimitField, string>;

/** The owner's operator grants that say what a profile may do, by key. Denials and per-person switches are not items. */
export const GRANT_KEYS = {
  invoicing: 'mtb3a.invoicing',
  team_access: 'mtb3a.team',
  accountant_access: 'mtb3a.accountant_access',
  email_receipts: 'mtb3a.email_receipts',
  invoice_inbox: 'mtb3a.invoice_inbox',
  agent_access: 'mtb3a.agent_access',
} as const satisfies Partial<Record<Feature, string>>;

const derived = (kind: CatalogItem['kind']): CatalogItem => ({ app: 'MTB3A', kind, limits: kind === 'limit' ? ['max'] : [], sellers: [] });

export const CATALOG: Readonly<Record<string, CatalogItem>> = {
  ...Object.fromEntries([...Object.values(PLAN_FEATURE_KEYS), ...Object.values(GRANT_KEYS)].map((key) => [key, derived('feature')])),
  ...Object.fromEntries(Object.values(PLAN_LIMIT_KEYS).map((key) => [key, derived('limit')])),
  /** MUT-2634: the seats bought on top of a plan's, one more partner or staff member each. */
  'mtb3a.extra_seats': derived('limit'),
  /** Mthool's work hours. Basel: Malafat sells it too. */
  'hr.work_hours': { app: 'MTHOOL', kind: 'feature', limits: ['employees'], sellers: ['MTB3A', 'MALAFAT', 'MTHOOL'] },
  'pos.issuing': { app: 'SONDOK', kind: 'feature', limits: ['devices'], sellers: ['MTB3A', 'SONDOK'] },
  'legal.case_management': { app: 'MALAFAT', kind: 'feature', limits: [], sellers: ['MALAFAT'] },
  /** BAR-347: Malafat's add-ons on the Barmajiyat bill. Only the billing engine turns them on, and only its answer says so. */
  ...Object.fromEntries(['guest_collaboration', 'custom_domain', 'annex_generator', 'client_portal', 'hr_compliance', 'litigation_tracking', 'custom_integration'].map((k) => [`legal.${k}`, { app: 'MALAFAT', kind: 'feature', limits: [], sellers: [] } satisfies CatalogItem])),
  /** MUT-1843: Makhzan's document requests and signatures. Only MTB3A sells them: Makhzan cannot switch itself on. */
  'docs.requests': { app: 'DOCS', kind: 'feature', limits: [], sellers: ['MTB3A'] },
  'docs.signatures': { app: 'DOCS', kind: 'feature', limits: [], sellers: ['MTB3A'] },
  /** BAR-207: how many requests a month a Makhzan plan has. Without it Makhzan gives its own free ones. */
  'docs.requests_per_month': { app: 'DOCS', kind: 'limit', limits: ['max'], sellers: ['MTB3A'] },
};

export const CATALOG_KEYS: readonly string[] = Object.keys(CATALOG);

/**
 * MUT-1843 (ADR-755): whether an app sees the item at all; `null` is a member's own session. An item of an app that only
 * reads (Makhzan) is that app's and the operator's: to Malafat, Mthool, Sondok and a member it is an unknown key, so every
 * answer there was before it stays the same. MUT-1850 shows it to the owner.
 */
export function visibleTo(app: IntegrationProvider | null, key: string): boolean {
  const item = catalogItem(key);
  // BAR-347: what only the billing engine answers is no item here, for anyone.
  if (item !== null && item.app !== 'MTB3A' && item.sellers.length === 0) return false;
  return item === null || item.app === 'MTB3A' || item.app === app || !readsEntitlementsOnly(item.app);
}

export function catalogItem(key: string): CatalogItem | null {
  return Object.hasOwn(CATALOG, key) ? CATALOG[key]! : null;
}
