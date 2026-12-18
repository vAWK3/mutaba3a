import type {
  ApproveIncomeInvoiceDailyTotal,
  ApproveIncomeInvoiceItem,
  ApproveIncomeInvoiceResult,
  ApproveIncomeInvoicesRequest,
  Currency,
  IncomeInvoice,
  IncomeInvoiceDailyGroup,
  IncomeInvoiceDocType,
  UpdateIncomeInvoiceRequest,
} from '../api/client';
import { nextReceiptId } from './receiptQueries';

/**
 * MUT-509: the rules of Income › Invoices, pure. Which rows the sheet shows (items, a day's walk-ins as one group),
 * which filter each sits in, the action each offers and checks by default, what an approval sends, how a batch is
 * packed (at most 50 ids a request, a group never split) and what the summary says. The page and the drawer only draw.
 */

export type InboxFilter = 'attention' | 'matched' | 'new' | 'duplicates';
export const INBOX_FILTERS: readonly InboxFilter[] = ['attention', 'matched', 'new', 'duplicates'];

export interface ItemRow {
  kind: 'item';
  key: string;
  item: IncomeInvoice;
  /** Set on a kid row: the group row it sits under. */
  groupKey?: string;
}

export interface GroupRow {
  kind: 'group';
  key: string;
  day: string;
  currency: Currency;
  /** The rate of a day split by VAT rate; null when the day has one rate. */
  rateBasisPoints: number | null;
  ids: string[];
  items: IncomeInvoice[];
  /** The server's total for the day; null once the day is split by rate (the server totals the whole day). */
  totalMinor: string | null;
  /** False while one of the day's items has no amount yet (the server's `complete`). */
  complete: boolean;
  /** The day mixes VAT rates: the server refuses one total for it (MIXED_VAT_RATES). */
  mixed: boolean;
  /** A Z report: the day's one summary, a group of one. */
  zReport: boolean;
  expanded: boolean;
}

export type InboxRow = ItemRow | GroupRow;

export type InboxChoice =
  | 'attach'
  | 'settle'
  | 'credit'
  | 'addOwed'
  | 'addReceived'
  | 'daily'
  | 'skip'
  | 'registerAnyway'
  | 'attachExisting'
  | 'move'
  | 'include'
  | 'leaveOut';

const DAILY_KEY = /^daily:(\d{4}-\d{2}-\d{2}):([A-Z]{3})(?::(\d+))?$/;

/** A day's key, `daily:<date>:<currency>`, with the rate (basis points, as written) a split row adds. */
export function parseDailyKey(key: string): { day: string; currency: Currency; rate: string | null } | null {
  const match = DAILY_KEY.exec(key);
  if (!match) return null;
  return { day: match[1]!, currency: match[2] as Currency, rate: match[3] ?? null };
}

const rateOf = (item: IncomeInvoice) => item.fields.vatRateBasisPoints ?? -1;

/** The day's items split into the rows the server can total: Z reports alone, the rest by VAT rate. */
function splitDay(items: IncomeInvoice[]): { items: IncomeInvoice[]; rate: number | null; zReport: boolean }[] {
  const zReports = items.filter((i) => i.fields.docType === 'DAILY_SUMMARY');
  const rest = items.filter((i) => i.fields.docType !== 'DAILY_SUMMARY');
  const byRate = new Map<number, IncomeInvoice[]>();
  for (const item of rest) byRate.set(rateOf(item), [...(byRate.get(rateOf(item)) ?? []), item]);
  const parts = [...byRate.entries()].map(([rate, list]) => ({ items: list, rate: rate < 0 ? null : rate, zReport: false }));
  return [...parts, ...zReports.map((z) => ({ items: [z], rate: z.fields.vatRateBasisPoints, zReport: true }))];
}

/**
 * The sheet's rows, in the server's order: an item; or, for a walk-in sale whose day the page totals, one group row
 * where the day's first item stands, its kids after it while expanded. A day mixing VAT rates is one row per rate.
 */
export function rowsOf(items: readonly IncomeInvoice[], dailyGroups: readonly IncomeInvoiceDailyGroup[], expanded: ReadonlySet<string>): InboxRow[] {
  const totals = new Map(dailyGroups.map((g) => [g.key, g]));
  const byDay = new Map<string, IncomeInvoice[]>();
  for (const item of items) {
    if (item.dailyGroup && totals.has(item.dailyGroup)) byDay.set(item.dailyGroup, [...(byDay.get(item.dailyGroup) ?? []), item]);
  }
  const rows: InboxRow[] = [];
  const placed = new Set<string>();
  for (const item of items) {
    const dayKey = item.dailyGroup;
    const total = dayKey ? totals.get(dayKey) : undefined;
    if (!dayKey || !total) {
      rows.push({ kind: 'item', key: item.id, item });
      continue;
    }
    if (placed.has(dayKey)) continue;
    placed.add(dayKey);
    const parts = splitDay(byDay.get(dayKey)!);
    const split = parts.length > 1;
    const mixed = parts.filter((p) => !p.zReport).length > 1;
    for (const part of parts) {
      const key = !split ? dayKey : part.zReport ? `${dayKey}:z:${part.items[0]!.id}` : `${dayKey}:${part.rate ?? 'none'}`;
      const open = expanded.has(key);
      rows.push({
        kind: 'group',
        key,
        day: total.date,
        currency: total.currency,
        rateBasisPoints: split && !part.zReport ? part.rate : null,
        ids: part.items.map((i) => i.id),
        items: part.items,
        totalMinor: split ? null : total.totalMinor,
        complete: total.complete,
        mixed: mixed && !part.zReport,
        zReport: part.zReport,
        expanded: open,
      });
      if (open) for (const kid of part.items) rows.push({ kind: 'item', key: kid.id, item: kid, groupKey: key });
    }
  }
  return rows;
}

const REQUIRED: readonly (keyof IncomeInvoice['fields'])[] = ['number', 'documentDate', 'currency', 'grossMinor'];
const NEEDS_VAT: readonly IncomeInvoiceDocType[] = ['TAX_INVOICE', 'INVOICE_RECEIPT'];

/** The fields an approval would refuse as missing (FIELD_MISSING), in the form's order. */
export function missingFields(item: IncomeInvoice): (keyof IncomeInvoice['fields'])[] {
  const missing = REQUIRED.filter((field) => item.fields[field] === null || item.fields[field] === '');
  if (item.fields.docType && NEEDS_VAT.includes(item.fields.docType) && item.fields.vatMinor === null) missing.push('vatMinor');
  return missing;
}

function itemNeedsAttention(item: IncomeInvoice, refused: ReadonlyMap<string, string>): boolean {
  return item.reading === 'failed' || item.billToYou || item.draft || item.rateUnusual || item.scanStatus !== 'CLEAN' || refused.has(item.id) || (item.reading === 'done' && missingFields(item).length > 0);
}

export interface FilterContext {
  /** The reason the last approval refused, by id (or by group row key). */
  refused: ReadonlyMap<string, string>;
}

function numbersSeenTwice(rows: readonly InboxRow[]): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const row of rows) {
    const items = row.kind === 'group' ? row.items : row.groupKey ? [] : [row.item];
    for (const item of items) {
      const number = item.fields.number;
      if (!number) continue;
      if (seen.has(number)) twice.add(number);
      seen.add(number);
    }
  }
  return twice;
}

/** The filters a top-level row sits in: Needs attention, and at most one of Matched, New and Duplicates. */
export function filtersOf(row: InboxRow, rows: readonly InboxRow[], ctx: FilterContext, twice: Set<string> = numbersSeenTwice(rows)): InboxFilter[] {
  if (row.kind === 'group') {
    const attention = row.mixed || !row.complete || ctx.refused.has(row.key) || row.items.some((i) => itemNeedsAttention(i, ctx.refused));
    return attention ? ['attention', 'new'] : ['new'];
  }
  const { item } = row;
  const out: InboxFilter[] = itemNeedsAttention(item, ctx.refused) ? ['attention'] : [];
  const action = item.suggestion?.action;
  if (action === 'duplicate' || item.duplicateOf || (item.fields.number && twice.has(item.fields.number))) out.push('duplicates');
  else if (action === 'attach' || action === 'settle' || action === 'credit') out.push('matched');
  else if (action === 'add' || action === 'daily') out.push('new');
  return out;
}

export type FilterCounts = Record<InboxFilter | 'all', number>;

/** Each filter's count over the top-level rows (a kid counts with its group). */
export function filterCounts(rows: readonly InboxRow[], ctx: FilterContext): FilterCounts {
  const twice = numbersSeenTwice(rows);
  const counts: FilterCounts = { all: 0, attention: 0, matched: 0, new: 0, duplicates: 0 };
  for (const row of rows) {
    if (row.kind === 'item' && row.groupKey) continue;
    counts.all += 1;
    for (const filter of filtersOf(row, rows, ctx, twice)) counts[filter] += 1;
  }
  return counts;
}

/** The rows a filter shows: its top-level rows, each group's kids following it. */
export function rowsInFilter(rows: readonly InboxRow[], filter: InboxFilter | 'all', ctx: FilterContext): InboxRow[] {
  if (filter === 'all') return [...rows];
  const twice = numbersSeenTwice(rows);
  const kept = new Set(rows.filter((r) => !(r.kind === 'item' && r.groupKey) && filtersOf(r, rows, ctx, twice).includes(filter)).map((r) => r.key));
  return rows.filter((r) => kept.has(r.kind === 'item' && r.groupKey ? r.groupKey : r.key));
}

const naturalAdd = (item: IncomeInvoice): 'addOwed' | 'addReceived' => (item.fields.docType === 'TAX_INVOICE' || item.fields.docType === null ? 'addOwed' : 'addReceived');
const otherAdd = (item: IncomeInvoice): 'addOwed' | 'addReceived' => (naturalAdd(item) === 'addOwed' ? 'addReceived' : 'addOwed');

/** The action Select's options for a row, the suggested one first (the plan's table, §5.3). */
export function actionOptionsOf(row: InboxRow, { receiptsLibrary }: { receiptsLibrary: boolean }): InboxChoice[] {
  if (row.kind === 'group') return ['daily', 'skip'];
  if (row.groupKey) return ['include', 'leaveOut'];
  const { item } = row;
  switch (item.suggestion?.action) {
    case 'attach':
      return ['attach', naturalAdd(item), 'skip'];
    case 'settle':
      return ['settle', 'addReceived', 'skip'];
    case 'credit':
      return ['credit', 'skip'];
    case 'add':
    case 'daily':
      return [naturalAdd(item), otherAdd(item), 'skip'];
    case 'duplicate':
      return (item.suggestion?.candidates.length ?? 0) > 0 ? ['skip', 'attachExisting', 'registerAnyway'] : ['skip', 'registerAnyway'];
    case 'draft':
      // MUT-2210: a draft is skipped by default; registering it is the person's call.
      return ['skip', 'registerAnyway'];
    case 'move_to_receipts':
      return receiptsLibrary ? ['move', 'skip'] : ['skip'];
    default:
      return [];
  }
}

export type InboxAs = 'owed' | 'received' | 'expense' | 'daily';

/** The As column: what the chosen action registers the invoice as; null when it registers nothing. */
export function asOf(row: InboxRow, choice: InboxChoice | null): InboxAs | null {
  const kindOf = (): InboxAs | null => {
    if (row.kind !== 'item') return null;
    const kind = row.item.suggestion?.candidates[0]?.entryKind;
    return kind === 'RECEIVED' ? 'received' : kind === 'OWED' ? 'owed' : null;
  };
  switch (choice) {
    case 'addOwed':
    case 'credit':
      return 'owed';
    case 'addReceived':
    case 'settle':
      return 'received';
    case 'attach':
    case 'attachExisting':
      return kindOf();
    case 'registerAnyway':
      return row.kind === 'item' && naturalAdd(row.item) === 'addReceived' ? 'received' : 'owed';
    case 'daily':
    case 'include':
      return 'daily';
    case 'move':
      return 'expense';
    default:
      return null;
  }
}

function itemConfident(item: IncomeInvoice): boolean {
  return item.reading === 'done' && item.scanStatus === 'CLEAN' && !item.rateUnusual && !item.billToYou && !item.draft && !item.duplicateOf && missingFields(item).length === 0;
}

/** Checked when the sheet opens: confident attach, settle, credit, add and daily rows only. */
export function checkedByDefault(row: InboxRow): boolean {
  if (row.kind === 'group') return row.complete && !row.mixed && row.items.every((i) => i.reading === 'done' && i.scanStatus === 'CLEAN' && !i.rateUnusual);
  if (row.groupKey) return false;
  const action = row.item.suggestion?.action;
  return (action === 'attach' || action === 'settle' || action === 'credit' || action === 'add') && itemConfident(row.item);
}

/** A client the person chose: one in the directory, or a typed name to create with the approval. null: as read. */
export type ClientChoice = { id: string } | { name: string } | null;

export interface ApproveExtras {
  client?: ClientChoice;
  /** The drawer's corrections, sent with the approval (stored with it). */
  fields?: UpdateIncomeInvoiceRequest;
  /** The match the person picked, when not the first candidate. */
  candidate?: { entryKind: 'OWED' | 'RECEIVED'; entryId: string };
  allowDuplicate?: boolean;
}

function withFields(base: ApproveIncomeInvoiceItem, fields: UpdateIncomeInvoiceRequest | undefined, docType?: IncomeInvoiceDocType): ApproveIncomeInvoiceItem {
  const merged = { ...(fields ?? {}), ...(docType ? { docType } : {}) };
  return Object.keys(merged).length > 0 ? { ...base, fields: merged } : base;
}

function customerOf(client: ClientChoice | undefined): Pick<ApproveIncomeInvoiceItem, 'customer'> {
  if (!client) return {};
  return 'id' in client ? { customer: { id: client.id } } : { customer: { name: client.name, taxId: null } };
}

/** One item's approval for a choice. Add switches the type when it goes the other way; only Add carries a client. */
export function approveItemOf(item: IncomeInvoice, choice: InboxChoice, extras: ApproveExtras = {}): ApproveIncomeInvoiceItem {
  const { id } = item;
  const candidate = extras.candidate ?? item.suggestion?.candidates[0];
  const dup = extras.allowDuplicate ? { allowDuplicate: true } : {};
  switch (choice) {
    case 'attach':
    case 'attachExisting':
      return withFields({ id, action: 'attach', ...(candidate ? { entryKind: candidate.entryKind, entryId: candidate.entryId } : {}), ...dup }, extras.fields);
    case 'settle':
    case 'credit':
      return withFields({ id, action: choice, ...(candidate ? { receivableId: candidate.entryId } : {}), ...dup }, extras.fields);
    case 'addOwed':
    case 'addReceived':
    case 'registerAnyway': {
      const add = choice === 'registerAnyway' ? naturalAdd(item) : choice;
      const docType = item.fields.docType ?? 'TAX_INVOICE';
      const switched: IncomeInvoiceDocType | undefined =
        add === 'addReceived' && docType === 'TAX_INVOICE' ? 'INVOICE_RECEIPT' : add === 'addOwed' && docType !== 'TAX_INVOICE' ? 'TAX_INVOICE' : undefined;
      const base: ApproveIncomeInvoiceItem = { id, action: 'add', ...customerOf(extras.client), ...(choice === 'registerAnyway' ? { allowDuplicate: true } : dup) };
      return withFields(base, extras.fields, switched);
    }
    default:
      return { id, action: 'skip' };
  }
}

/** A group's daily total, without the kids the person left out. */
export function dailyTotalOf(row: GroupRow, leftOut: ReadonlySet<string>, allowDuplicate = false): ApproveIncomeInvoiceDailyTotal {
  return { ids: row.ids.filter((id) => !leftOut.has(id)), day: row.day, currency: row.currency, ...(allowDuplicate ? { allowDuplicate: true } : {}) };
}

export type ApproveUnit = { kind: 'item'; item: ApproveIncomeInvoiceItem } | { kind: 'daily'; total: ApproveIncomeInvoiceDailyTotal } | { kind: 'move'; id: string };

/** The server's cap on ids in one approval. */
export const APPROVE_BATCH_MAX = 50;

const idsIn = (unit: ApproveUnit) => (unit.kind === 'daily' ? unit.total.ids.length : 1);

/** Approvals packed into requests of at most 50 ids, in order, a group never split; moves apart, run after. */
export function buildApproveBatches(units: readonly ApproveUnit[]): { requests: ApproveIncomeInvoicesRequest[]; moves: string[] } {
  const requests: ApproveIncomeInvoicesRequest[] = [];
  const moves: string[] = [];
  let current: ApproveIncomeInvoicesRequest = {};
  let size = 0;
  const flush = () => {
    if (size > 0) requests.push(current);
    current = {};
    size = 0;
  };
  for (const unit of units) {
    if (unit.kind === 'move') {
      moves.push(unit.id);
      continue;
    }
    const n = idsIn(unit);
    if (size + n > APPROVE_BATCH_MAX) flush();
    if (unit.kind === 'item') current.items = [...(current.items ?? []), unit.item];
    else current.dailyTotals = [...(current.dailyTotals ?? []), unit.total];
    size += n;
  }
  flush();
  return { requests, moves };
}

export type SummaryPart = 'linked' | 'added' | 'daily' | 'skipped' | 'moved' | 'refused';

/** The summary's parts in order, zero parts left out. A daily total counts once however many receipts it took. */
export function approveSummary(results: readonly ApproveIncomeInvoiceResult[], moved: number): [SummaryPart, number][] {
  const counts: Record<SummaryPart, number> = { linked: 0, added: 0, daily: 0, skipped: 0, moved, refused: 0 };
  const days = new Set<string>();
  for (const result of results) {
    if (result.status === 'skipped') counts.skipped += 1;
    else if (result.status === 'refused') counts.refused += 1;
    else {
      const action = result.outcome?.action;
      if (action === 'daily') days.add(result.outcome?.receivableId ?? result.id);
      else if (action === 'add') counts.added += 1;
      else counts.linked += 1;
    }
  }
  counts.daily = days.size;
  const order: SummaryPart[] = ['linked', 'added', 'daily', 'skipped', 'moved', 'refused'];
  return order.filter((part) => counts[part] > 0).map((part) => [part, counts[part]]);
}

export type RefusalPlace = 'field' | 'matches' | 'banner' | 'client' | 'switch' | 'duplicate';

const FIELD_OF: Record<string, keyof IncomeInvoice['fields']> = {
  AMOUNTS_DONT_ADD_UP: 'vatMinor',
  RATE_UNCONFIRMED: 'vatRateBasisPoints',
  AMOUNT_INVALID: 'grossMinor',
  DATE_INVALID: 'documentDate',
};
const MATCH_REASONS = new Set(['ENTRY_NOT_FOUND', 'ENTRY_NOT_OPEN', 'RECEIVABLE_NOT_OPEN', 'EXTERNAL_INVOICE_EXISTS', 'ISSUED_HERE', 'HAS_DOCUMENT', 'CURRENCY_MISMATCH', 'EXCEEDS_OUTSTANDING', 'CREDIT_EXCEEDS_OUTSTANDING']);
const CLIENT_REASONS = new Set(['CUSTOMER_REQUIRED_FOR_OWED', 'CUSTOMER_NOT_FOUND', 'TAX_ID_INVALID']);
const FORM_FIELDS = new Set<string>(['number', 'documentDate', 'dueDate', 'currency', 'netMinor', 'vatMinor', 'grossMinor', 'vatRateBasisPoints']);

/** Where a refused approval's reason shows in the drawer. Anything unknown is the general banner. */
export function refusalTarget(reason: string, details?: Record<string, unknown>): { place: RefusalPlace; field?: keyof IncomeInvoice['fields'] } {
  if (reason === 'FIELD_MISSING') {
    const field = details?.field;
    return typeof field === 'string' && FORM_FIELDS.has(field) ? { place: 'field', field: field as keyof IncomeInvoice['fields'] } : { place: 'banner' };
  }
  const field = FIELD_OF[reason];
  if (field) return { place: 'field', field };
  if (reason === 'WRONG_DOC_TYPE') return { place: 'switch' };
  if (CLIENT_REASONS.has(reason)) return { place: 'client' };
  if (reason === 'DOCUMENT_NUMBER_EXISTS') return { place: 'duplicate' };
  if (MATCH_REASONS.has(reason)) return { place: 'matches' };
  return { place: 'banner' };
}

/** The next invoice to review after this one (the receipts rule): the one after it, else the first other one. */
export const nextInvoiceId = nextReceiptId;

/** gross − VAT, in minor units; null when either is unknown or VAT is more than the total. */
export function netFromEdits(gross: string | null, vat: string | null): string | null {
  if (gross === null || vat === null || !/^\d+$/.test(gross) || !/^\d+$/.test(vat)) return null;
  const net = BigInt(gross) - BigInt(vat);
  return net < 0n ? null : net.toString();
}

export type OutcomeKey = 'addedOwed' | 'addedReceived' | 'attached' | 'settled' | 'credited' | 'daily' | 'moved' | 'discarded';

/** What became of an item that left To review, in the Registered and All lists. */
export function outcomeKeyOf(item: IncomeInvoice): OutcomeKey | null {
  if (item.status === 'DISCARDED') return 'discarded';
  if (item.status === 'MOVED') return 'moved';
  const action = item.outcome?.action;
  if (!action) return null;
  if (action === 'add') return item.fields.docType === 'TAX_INVOICE' ? 'addedOwed' : 'addedReceived';
  const keys: Record<string, OutcomeKey> = { attach: 'attached', settle: 'settled', credit: 'credited', daily: 'daily', moved: 'moved' };
  return keys[action] ?? null;
}

/** Where "Show" / "Open entry" goes: the Owed it made, else the Received, else the receipt a bill became. */
export function entryLinkOf(profileId: string, outcome: IncomeInvoice['outcome'], docType: IncomeInvoiceDocType | null): { to: string; search: Record<string, string> } | null {
  if (!outcome) return null;
  if (outcome.receiptId) return { to: `/p/${profileId}/expenses/receipts/${outcome.receiptId}`, search: {} };
  const owedFirst = outcome.action === 'credit' || docType === 'TAX_INVOICE' || docType === 'CREDIT_NOTE' || !outcome.paymentId;
  if (owedFirst && outcome.receivableId) return { to: `/p/${profileId}/owed`, search: { income: outcome.receivableId } };
  if (outcome.paymentId) return { to: `/p/${profileId}/owed`, search: { view: 'received', payment: outcome.paymentId } };
  return null;
}
