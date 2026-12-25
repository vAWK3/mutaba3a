import { COUNTED } from '../expenses/approval.js';
import { formatMoney, type Currency } from '../money.js';
import { listAll } from '../repositories/list-all.js';
import type { ExpenseCursor, ExpensePage, ExpenseRecord, InstallmentRecord, LedgerStore, Organization, ProjectRecord } from '../repositories/ports.js';
import { latestTerms, termsTimeline } from '../retainers/terms.js';
import { spendCreditsBetween, withSpendCredits } from '../summaries/spend-credits.js';
import { matterFigures, type MatterCurrencyFigures } from './figures.js';

/**
 * MUT-2612 (ADR-791): every matter of a profile with its figures, in one call. The profile's Owed, agreements and
 * expenses are read once and shared out; only Received and a fee's parts are read per matter.
 */
export async function listMatters(store: LedgerStore, organization: Organization, today: string) {
  const id = organization.id;
  const matters = await listAll((cursor) => store.projects.list(id, { kind: 'malafat' }, { limit: 200, cursor }));
  if (matters.length === 0) return [];
  const [receivables, agreements, customers, references, expenses] = await Promise.all([
    listAll((cursor) => store.receivables.list(id, {}, { limit: 200, cursor })),
    listAll((cursor) => store.agreements.list(id, {}, { limit: 200, cursor })),
    listAll((cursor) => store.customers.list(id, {}, { limit: 200, cursor })),
    store.externalReferences.findByEntities(id, 'PROJECT', matters.map((m) => m.id)),
    allExpenses(store, id),
  ]);
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const linked = new Map(references.filter((r) => r.provider === 'MALAFAT').map((r) => [r.entityId, r]));

  const rows: Array<{ project: ProjectRecord; customerName: string | null; reference: (typeof references)[number] | null; figures: MatterCurrencyFigures[] }> = [];
  for (const project of matters) {
    const own = agreements.filter((a) => a.projectId === project.id);
    const installments: InstallmentRecord[] = [];
    const monthly = new Map<string, bigint>();
    for (const a of own) {
      if (a.type !== 'RECURRING') installments.push(...(await store.agreements.listInstallments(id, a.id)));
      else if (a.status === 'ACTIVE') monthly.set(a.id, latestTerms(termsTimeline(a, await store.agreements.listVersions(id, a.id))).grossMinor);
    }
    const payments = await listAll((cursor) => store.payments.list(id, { projectId: project.id, status: 'POSTED' }, { limit: 200, cursor }));
    rows.push({
      project,
      customerName: project.customerId ? (names.get(project.customerId) ?? null) : null,
      reference: linked.get(project.id) ?? null,
      figures: matterFigures({ agreements: own, installments, monthly, receivables: receivables.filter((r) => r.projectId === project.id), payments, expenses: expenses.filter((e) => e.projectId === project.id) }, today),
    });
  }
  return rows;
}

/** Approved expenses, supplier credits on them as negative rows (MUT-1810). */
async function allExpenses(store: LedgerStore, organizationId: string) {
  const rows: ExpenseRecord[] = [];
  let cursor: ExpenseCursor | null = null;
  do {
    const page: ExpensePage = await store.expenses.list(organizationId, { ...COUNTED }, { limit: 200, cursor });
    rows.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return withSpendCredits(rows, await spendCreditsBetween(store, organizationId, null, '9999-12-31')) as Array<{ projectId: string | null; currency: string; amountMinor: bigint }>;
}

export function serializeMatterFigures(f: MatterCurrencyFigures) {
  const fmt = (minor: bigint) => formatMoney({ minor, currency: f.currency as Currency });
  return {
    currency: f.currency,
    fee: f.fee ? { amount: fmt(f.fee.minor), monthly: f.fee.monthly } : null,
    collected: fmt(f.collectedMinor),
    toCollect: f.toCollectMinor === null ? null : fmt(f.toCollectMinor),
    expenses: fmt(f.expensesMinor),
  };
}
