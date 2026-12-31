import { useQuery } from '@tanstack/react-query';
import { api, type Currency } from '../api/client';
import { profileKey } from '../session/me';
import type { PickedEntries } from './projects';

/**
 * MUT-1457: the entries of one project, or the ones that could join it, as one flat list of rows (the existing list
 * endpoints, filtered by `projectId` or by a date window). Pure shaping here, the reads in the hooks below.
 */
export type EntryKind = 'expense' | 'receivable' | 'payment';

export interface ProjectEntry {
  key: string;
  kind: EntryKind;
  id: string;
  /** Expenses go out, Owed and Received come in. */
  direction: 'in' | 'out';
  /** `YYYY-MM-DD`. */
  date: string;
  title: string;
  amount: string;
  currency: Currency;
  customerId: string | null;
  projectId: string | null;
  /** MUT-2595: an Owed past its due date (the server's OVERDUE). */
  late?: boolean;
  /** Where an Owed or a Received came from (MUT-2553: what opens). */
  origin?: string;
}

const LIMIT = 100;

interface Rows {
  expenses: Array<{ id: string; occurredOn: string; title?: string | null; vendor?: string | null; amount: string; currency: Currency; customerId?: string | null; projectId?: string | null }>;
  receivables: Array<{ id: string; status?: string; origin?: string; dueDate: string; title: string | null; gross: string; currency: Currency; customerId: string; projectId: string | null }>;
  payments: Array<{ id: string; origin?: string; receivedOn: string; reference: string | null; amount: string; currency: Currency; customerId: string | null; projectId: string | null; status?: string }>;
}

export function entriesOf(rows: Rows): ProjectEntry[] {
  const out: ProjectEntry[] = [
    ...rows.expenses.map((e): ProjectEntry => ({ key: `e:${e.id}`, kind: 'expense', id: e.id, direction: 'out', date: e.occurredOn, title: e.title ?? e.vendor ?? '', amount: e.amount, currency: e.currency, customerId: e.customerId ?? null, projectId: e.projectId ?? null })),
    ...rows.receivables.map((r): ProjectEntry => ({ key: `r:${r.id}`, kind: 'receivable', id: r.id, direction: 'in', date: r.dueDate, title: r.title ?? '', amount: r.gross, currency: r.currency, customerId: r.customerId, projectId: r.projectId, origin: r.origin, late: r.status === 'OVERDUE' })),
    ...rows.payments.filter((p) => p.status !== 'REVERSED').map((p): ProjectEntry => ({ key: `p:${p.id}`, kind: 'payment', id: p.id, direction: 'in', date: p.receivedOn, title: p.reference ?? '', amount: p.amount, currency: p.currency, customerId: p.customerId, projectId: p.projectId, origin: p.origin })),
  ];
  return out.sort((a, b) => (a.date === b.date ? a.key.localeCompare(b.key) : b.date.localeCompare(a.date)));
}

export function pickedOf(entries: readonly ProjectEntry[], keys: ReadonlySet<string>): PickedEntries {
  const chosen = entries.filter((e) => keys.has(e.key));
  return {
    expenseIds: chosen.filter((e) => e.kind === 'expense').map((e) => e.id),
    receivableIds: chosen.filter((e) => e.kind === 'receivable').map((e) => e.id),
    paymentIds: chosen.filter((e) => e.kind === 'payment').map((e) => e.id),
  };
}

/** One entry as the request body: for Remove from project. */
export function pickedOne(entry: ProjectEntry): PickedEntries {
  return pickedOf([entry], new Set([entry.key]));
}

/** What the Add entries drawer offers: not on this project, and the customer the server will accept. */
export function candidateEntries(all: readonly ProjectEntry[], project: { id: string; customerId: string | null }): ProjectEntry[] {
  return all.filter((e) => {
    if (e.projectId === project.id) return false;
    // An Owed needs the project's own customer; an expense or Received with another customer is refused (PROJECT_CUSTOMER_MISMATCH)
    if (e.kind === 'receivable') return project.customerId !== null && e.customerId === project.customerId;
    return project.customerId === null || e.customerId === null || e.customerId === project.customerId;
  });
}

/** The default window of Add entries: the project's dates, else the last 90 days. */
export function entryWindow(project: { startOn: string | null; endOn: string | null }, today: string): { from: string; to: string } {
  if (project.startOn) return { from: project.startOn, to: project.endOn ?? today };
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 90);
  return { from: d.toISOString().slice(0, 10), to: today };
}

export function useProjectEntries(profileId: string, projectId: string) {
  return useQuery({
    queryKey: profileKey(profileId, 'projects-v2', 'entries', projectId),
    queryFn: async () => {
      const [expenses, receivables, payments] = await Promise.all([
        api.expenses(profileId, { projectId, limit: LIMIT }),
        api.receivables(profileId, { projectId, limit: LIMIT }),
        api.payments(profileId, { projectId, limit: LIMIT }),
      ]);
      return { entries: entriesOf({ expenses: expenses.items, receivables: receivables.items, payments: payments.items }), more: Boolean(expenses.nextCursor || receivables.nextCursor || payments.nextCursor) };
    },
    staleTime: 30_000,
  });
}

/** Entries in a window that could join a project (the Add entries drawer). */
export function useEntryCandidates(profileId: string, window: { from: string; to: string }, enabled: boolean) {
  return useQuery({
    queryKey: profileKey(profileId, 'projects-v2', 'candidates', window.from, window.to),
    enabled,
    queryFn: async () => {
      const [expenses, receivables, payments] = await Promise.all([
        api.expenses(profileId, { from: window.from, to: window.to, limit: LIMIT }),
        api.receivables(profileId, { dueAfter: window.from, dueBefore: window.to, limit: LIMIT }),
        api.payments(profileId, { receivedAfter: window.from, receivedBefore: window.to, limit: LIMIT }),
      ]);
      return entriesOf({ expenses: expenses.items, receivables: receivables.items, payments: payments.items });
    },
  });
}
