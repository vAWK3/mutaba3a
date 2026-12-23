import type { Currency, Project, ProjectCurrencyFigures, ProjectEntryChange } from '../api/client';

/**
 * MUT-1457 (ADR-475): the pure rules of the portal's Projects, so they are unit tests. A project is one object with an
 * optional customer; entries (expenses, Owed, Received) belong to one project each; figures are per currency, never summed.
 */

export const PROJECT_NAME_MAX = 120;

/** The profile's active projects first by name; archived ones are a footer. */
export function splitByStatus(projects: readonly Project[]): { active: Project[]; archived: Project[] } {
  const byName = (a: Project, b: Project) => a.name.localeCompare(b.name);
  return {
    active: projects.filter((p) => p.status === 'ACTIVE').sort(byName),
    archived: projects.filter((p) => p.status !== 'ACTIVE').sort(byName),
  };
}

export interface PickerRow {
  project: Project;
  /** Set when the project belongs to a customer other than the drawer's: picking it shows "This project is for {customer}". */
  mismatch: boolean;
}

/**
 * The Project field's rows (ux.md §1.5.2, refinement 2026-12-08). With a customer set: that customer's projects, then
 * projects with no customer; other customers' projects only when the person searches. With none set: every active
 * project, newest first. A firm submitter only ever sees projects with no customer. Archived projects are never offered.
 */
export function pickerRows(projects: readonly Project[], opts: { customerId?: string; query: string; submitter: boolean }): PickerRow[] {
  const q = opts.query.trim().toLowerCase();
  const matches = (p: Project) => q === '' || p.name.toLowerCase().includes(q);
  const active = projects.filter((p) => p.status === 'ACTIVE' && matches(p));
  if (opts.submitter) return active.filter((p) => p.customerId === null).map((project) => ({ project, mismatch: false }));
  if (!opts.customerId) {
    return [...active].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map((project) => ({ project, mismatch: false }));
  }
  const own = active.filter((p) => p.customerId === opts.customerId);
  const none = active.filter((p) => p.customerId === null);
  const others = q === '' ? [] : active.filter((p) => p.customerId !== null && p.customerId !== opts.customerId);
  return [
    ...own.map((project) => ({ project, mismatch: false })),
    ...none.map((project) => ({ project, mismatch: false })),
    ...others.map((project) => ({ project, mismatch: true })),
  ];
}

/** The new-project drawer's checks, before any request. */
export type ProjectFieldError = 'nameRequired' | 'endBeforeStart';
export function checkProject(values: { name: string; startOn: string; endOn: string }): Partial<Record<'name' | 'endOn', ProjectFieldError>> {
  const found: Partial<Record<'name' | 'endOn', ProjectFieldError>> = {};
  if (!values.name.trim()) found.name = 'nameRequired';
  if (values.startOn && values.endOn && values.endOn < values.startOn) found.endOn = 'endBeforeStart';
  return found;
}

/** What one currency block shows (ux.md §1.5.5): a currency with no income shows Expenses only, never a negative Left. */
export interface FigureRow {
  currency: Currency;
  income: string | null;
  owed: string | null;
  expenses: string;
  left: string | null;
}
export function figureRows(byCurrency: readonly ProjectCurrencyFigures[] | undefined): FigureRow[] {
  return (byCurrency ?? []).map((c) => {
    const hasIncome = c.income !== null;
    return { currency: c.currency, income: c.income, owed: hasIncome && c.owed !== '0' && !/^0(\.0+)?$/.test(c.owed) ? c.owed : null, expenses: c.expenses, left: hasIncome ? c.left : null };
  });
}

/** The project page's primary action: Record income on a customer's project, else Log expense. */
export function primaryAction(project: Pick<Project, 'customerId'>): 'income' | 'expense' {
  return project.customerId ? 'income' : 'expense';
}

/** How many of the picked entries already sit on another project, and which (the menu says it before acting). */
export interface PickedEntries {
  expenseIds: string[];
  receivableIds: string[];
  paymentIds: string[];
}
export function pickedCount(p: PickedEntries): number {
  return p.expenseIds.length + p.receivableIds.length + p.paymentIds.length;
}
export function inOtherProject(p: PickedEntries, projectOf: (kind: 'expense' | 'receivable' | 'payment', id: string) => string | null | undefined, target: string): { count: number; projectId: string | null } {
  const others = [
    ...p.expenseIds.map((id) => projectOf('expense', id)),
    ...p.receivableIds.map((id) => projectOf('receivable', id)),
    ...p.paymentIds.map((id) => projectOf('payment', id)),
  ].filter((id): id is string => Boolean(id) && id !== target);
  return { count: others.length, projectId: others[0] ?? null };
}

/** Undo for "Add to project": entries that moved go back to where they were; the rest come off the project. */
export function undoPlan(entries: PickedEntries, moved: readonly ProjectEntryChange[]): { remove: PickedEntries; restore: Array<{ projectId: string; entries: PickedEntries }> } {
  const movedIds = new Set(moved.map((m) => `${m.kind}:${m.id}`));
  const fresh = (kind: 'expense' | 'receivable' | 'payment', ids: string[]) => ids.filter((id) => !movedIds.has(`${kind}:${id}`));
  const remove: PickedEntries = { expenseIds: fresh('expense', entries.expenseIds), receivableIds: fresh('receivable', entries.receivableIds), paymentIds: fresh('payment', entries.paymentIds) };
  const byProject = new Map<string, PickedEntries>();
  for (const m of moved) {
    if (!m.fromProjectId) continue;
    const bucket = byProject.get(m.fromProjectId) ?? { expenseIds: [], receivableIds: [], paymentIds: [] };
    (m.kind === 'expense' ? bucket.expenseIds : m.kind === 'receivable' ? bucket.receivableIds : bucket.paymentIds).push(m.id);
    byProject.set(m.fromProjectId, bucket);
  }
  return { remove, restore: [...byProject].map(([projectId, e]) => ({ projectId, entries: e })) };
}

export interface CustomerProjectRow {
  project: Project;
  /** Per currency: what is still owed on it and what was collected; empty for a project with no income yet. */
  money: Array<{ currency: Currency; outstanding: string; paid: string }>;
}

/** The customer page's Projects section (AC6): every project of the customer, active first, with its money per currency. */
export function customerProjectRows(
  projects: readonly Project[],
  customerId: string,
  summary: { currencies: ReadonlyArray<{ currency: string; projects?: ReadonlyArray<{ projectId: string; outstanding: string; paid: string }> | undefined }> } | undefined,
): CustomerProjectRow[] {
  const own = projects.filter((p) => p.customerId === customerId);
  const rank = (p: Project) => (p.status === 'ACTIVE' ? 0 : 1);
  return own
    .map((project) => ({
      project,
      money: (summary?.currencies ?? []).flatMap((block) =>
        (block.projects ?? []).filter((x) => x.projectId === project.id).map((x) => ({ currency: block.currency as Currency, outstanding: x.outstanding, paid: x.paid })),
      ),
    }))
    .sort((a, b) => rank(a.project) - rank(b.project) || a.project.name.localeCompare(b.project.name));
}
