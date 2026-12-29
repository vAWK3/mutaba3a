import type { NavKind, YouRecords } from '../places';

/**
 * The + menu (MUT-2541, ADR-757): everything a person can make new, in the approved design's groups and order. It opens
 * no pages. Each entry opens its form over the page the person is on (`?create=<id>`, `CreateHost`) and closing it is
 * back on that page. An entry the role, the profile or the server doesn't allow is left out. Pure.
 */
export const CREATE_IDS = [
  'issue_document', 'quote', 'delivery_note', 'invoice',
  'income', 'expense', 'bill', 'cheque_in', 'cheque_out', 'conversion', 'statement', 'receipt',
  'customer', 'supplier', 'employee',
  'goal', 'set_aside', 'project', 'event',
  'allocation_check',
] as const;
export type CreateId = (typeof CREATE_IDS)[number];
export const isCreateId = (value: unknown): value is CreateId => typeof value === 'string' && (CREATE_IDS as readonly string[]).includes(value);

export type CreateGroup = 'documents' | 'money' | 'people' | 'plan' | 'check';
const GROUPS: ReadonlyArray<{ group: CreateGroup; ids: readonly CreateId[] }> = [
  { group: 'documents', ids: ['issue_document', 'quote', 'delivery_note', 'invoice'] },
  { group: 'money', ids: ['income', 'expense', 'bill', 'cheque_in', 'cheque_out', 'conversion', 'statement', 'receipt'] },
  { group: 'people', ids: ['customer', 'supplier', 'employee'] },
  { group: 'plan', ids: ['goal', 'set_aside', 'project', 'event'] },
  { group: 'check', ids: ['allocation_check'] },
];

/** What the open profile allows, read by `useCreateFacts` from the gates each page puts on its own Add button. */
export interface CreateFacts {
  kind: NavKind;
  /** The business's country gives allocation numbers (absent: it does). */
  clearance?: boolean;
  /** Issuing is set up here and the role issues. */
  issues: boolean;
  quotes: boolean;
  deliveryNotes: boolean;
  /** The invoice inbox: invoices made in another program. */
  invoiceInbox: boolean;
  recordsIncome: boolean;
  recordsReceived: boolean;
  writesExpenses: boolean;
  writesBills: boolean;
  cheques: boolean;
  statements: boolean;
  receipts: boolean;
  addsCustomers: boolean;
  addsEmployees: boolean;
  projects: boolean;
  /** MUT-2622: the server offers money in (You only reads it). */
  moneyIn?: boolean;
  /** Goals are on (You only). */
  goals: boolean;
  /** What You already holds; not read on another profile. */
  records: YouRecords;
  /** The lapse gate is open. */
  writable: boolean;
}

/** What You makes (MUT-2455): its own money and events; a customer or a project only where it already has some. */
const YOU_IDS: ReadonlySet<CreateId> = new Set(['income', 'expense', 'conversion', 'statement', 'receipt', 'customer', 'goal', 'set_aside', 'project', 'event']);

function shows(id: CreateId, f: CreateFacts): boolean {
  if (!f.writable) return false;
  if (f.kind === 'you' && !YOU_IDS.has(id)) return false;
  if (f.kind === 'you' && id === 'customer' && !f.records.customers) return false;
  if (f.kind === 'you' && id === 'project' && !f.records.projects) return false;
  // A firm submitter records their own expenses, nothing else (DR2)
  if (f.kind === 'submitter' && id !== 'expense' && id !== 'cheque_out' && id !== 'receipt') return false;
  switch (id) {
    case 'issue_document':
      return f.issues;
    case 'quote':
      return f.issues && f.quotes;
    case 'delivery_note':
      return f.issues && f.deliveryNotes;
    case 'invoice':
      return f.recordsReceived && f.invoiceInbox;
    case 'income':
      return f.recordsIncome;
    case 'expense':
      return f.writesExpenses;
    case 'bill':
      return f.writesBills;
    case 'cheque_in':
      // MUT-1935 AC 3: a personal profile has no cheque in
      return f.kind === 'business' && f.recordsReceived && f.cheques;
    case 'cheque_out':
      return f.writesExpenses && f.cheques;
    case 'statement':
      return f.statements;
    case 'receipt':
      return f.receipts;
    case 'customer':
      return f.addsCustomers;
    case 'supplier':
      // The Suppliers list is a business's place (MUT-2551)
      return f.kind === 'business' && f.writesBills;
    case 'employee':
      return f.addsEmployees;
    case 'goal':
    case 'set_aside':
      return f.kind === 'you' && f.goals;
    case 'project':
      return f.projects;
    case 'conversion':
    case 'event':
      return true;
    case 'allocation_check':
      return f.kind === 'business' && f.clearance !== false;
  }
}

export function createGroupsFor(facts: CreateFacts): Array<{ group: CreateGroup; ids: CreateId[] }> {
  return GROUPS.map(({ group, ids }) => ({ group, ids: ids.filter((id) => shows(id, facts)) })).filter(({ ids }) => ids.length > 0);
}

/** The entry's word. A person with no documents of a business uploads receipts; a business uploads files. */
export function createLabel(id: CreateId, kind: NavKind, moneyIn = false): string {
  // MUT-2622: You's word for what comes in.
  if (id === 'income' && kind === 'you' && moneyIn) return 'hosted.moneyIn.title';
  if (id === 'receipt' && kind !== 'business') return 'hosted.nav.create.receiptOnly';
  return `hosted.nav.create.${id}`;
}
