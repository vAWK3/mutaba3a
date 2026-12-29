import { todayIn, type IsoDate } from '../dates.js';
import { organizationRules, type JurisdictionPack } from '../jurisdictions/index.js';
import type { DealerType } from '../issuing/types.js';
import { isBusinessProfile } from '../personal-profile.js';
import type { ExpenseRecord, LedgerStore, NeedsReceiptCursor, Organization } from '../repositories/ports.js';
import { effectiveKind } from '../vat-periods/pack.js';
import { categoryNameKey } from './names.js';
import { presetNameKeys } from './presets.js';
import { fxKey, periodDue, vatAtRisk, type VatAtRisk, type VatAtRiskExpense, type VatAtRiskInput } from './vat-at-risk.js';

/**
 * MUT-1795 (ADR-635): the reads behind `vatAtRisk` for one profile: its VAT rhythm and period (as GET
 * /v1/expenses/vat-period reads them), the Needs receipt rows dated in the period, the Salaries category, and the
 * official rate of each (day, currency) a foreign expense with VAT recorded needs. The route and Books check R17 share it.
 */

/** Dealers with no input VAT to reclaim: an exempt dealer (עוסק פטור) and a non-profit (מלכ"ר). */
const NOT_REGISTERED_DEALERS: ReadonlySet<DealerType> = new Set(['EXEMPT', 'NONPROFIT']);

/** Needs receipt pages read for one period; a period with more rows than this counts the first ones only. */
const PAGE = 100;
const MAX_PAGES = 50;

export type VatAtRiskStore = {
  vatPeriods: Pick<LedgerStore['vatPeriods'], 'viewsOf'>;
  expenses: Pick<LedgerStore['expenses'], 'needsReceipt'>;
  expenseCategories: Pick<LedgerStore['expenseCategories'], 'list'>;
};

/** Where official rates come from (the pack's rate reader's deps); null = foreign expenses with VAT recorded are all `unknown`. */
export type VatAtRiskRates = Parameters<NonNullable<JurisdictionPack['currency']['foreign']>['rateOn']>[0] | null;

async function needsReceiptRows(store: VatAtRiskStore, organizationId: string, from: IsoDate, to: IsoDate): Promise<ExpenseRecord[]> {
  const rows: ExpenseRecord[] = [];
  let cursor: NeedsReceiptCursor | null = null;
  for (let i = 0; i < MAX_PAGES; i += 1) {
    const page = await store.expenses.needsReceipt(organizationId, { limit: PAGE, cursor }, { from, to });
    rows.push(...page.items.map((item) => item.expense));
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return rows;
}

async function salaryCategoryIds(store: VatAtRiskStore, organizationId: string): Promise<ReadonlySet<string>> {
  const keys = new Set(presetNameKeys('salaries'));
  const categories = await store.expenseCategories.list(organizationId, { includeArchived: true });
  return new Set(categories.filter((c) => keys.has(categoryNameKey(c.name))).map((c) => c.id));
}

export async function loadVatAtRisk(store: VatAtRiskStore, rates: VatAtRiskRates, organization: Organization, now: Date): Promise<VatAtRisk> {
  const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
  const pack = organizationRules(view?.country ?? null, organization);
  const registered = isBusinessProfile(organization) && !(view?.dealerType && NOT_REGISTERED_DEALERS.has(view.dealerType));
  const today = todayIn(organization.timezone, now);
  const period = registered && view ? periodDue(effectiveKind(view), today, pack.vat.periods) : null;
  const base = { registered, period, baseCurrency: pack.currency.base, standardRateOn: (d: IsoDate) => pack.vat.rateOn(d), rates: new Map() } satisfies Omit<VatAtRiskInput, 'expenses'>;
  if (!registered || !period) return vatAtRisk({ ...base, expenses: [] });

  const [rows, salaries] = await Promise.all([needsReceiptRows(store, organization.id, period.startDate, period.endDate), salaryCategoryIds(store, organization.id)]);
  const expenses: VatAtRiskExpense[] = rows.map((e) => ({ id: e.id, occurredOn: e.occurredOn, amountMinor: e.amountMinor, currency: e.currency, vatTreatment: e.vatTreatment, vatMinor: e.vatMinor, salary: e.categoryId !== null && salaries.has(e.categoryId) }));
  return vatAtRisk({ ...base, expenses, rates: await officialRates(rates, pack.currency.foreign, expenses, pack.currency.base) });
}

/** One read per distinct (day, currency) of a foreign expense with VAT recorded; a failed read is a missing rate. */
async function officialRates(deps: VatAtRiskRates, foreign: JurisdictionPack['currency']['foreign'], expenses: readonly VatAtRiskExpense[], baseCurrency: string): Promise<VatAtRiskInput['rates']> {
  const out = new Map<string, { rate: string; source: string; publishedOn: string }>();
  if (!deps || !foreign) return out;
  const wanted = new Map<string, { date: IsoDate; currency: string }>();
  for (const e of expenses) if (e.currency !== baseCurrency && e.vatTreatment === 'STANDARD_RATED' && e.vatMinor !== null && e.vatMinor > 0n) wanted.set(fxKey(e.occurredOn, e.currency), { date: e.occurredOn, currency: e.currency });
  for (const [key, { date, currency }] of wanted) {
    if (!foreign.currencies.includes(currency)) continue;
    const found = await foreign.rateOn(deps, date, currency).catch(() => null);
    if (found) out.set(key, { rate: found.rate, source: foreign.rateSource, publishedOn: found.publishedOn });
  }
  return out;
}
