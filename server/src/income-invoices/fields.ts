import type { IncomeInvoiceDirectionCounts, IncomeInvoiceDocType, IncomeInvoiceRecord, JsonObject } from '../repositories/ports.js';
import type { IssuedInvoiceReading } from './reading/types.js';
import { roundHalfUpDiv } from '../vat.js';

/**
 * MUT-507 (ADR-448 decision 9): what an inbox item says, as the person sees it. The reader writes only `read`; a person's
 * corrections go to `edited`; the effective value of each field is the corrected one when the person set it (a null
 * they sent clears it), otherwise the read one. Computed here only, on the server: every route and the approval read it.
 */

/** The fields a person may correct (PATCH /v1/income-invoices/{id}). */
export const EDITABLE_FIELDS = ['number', 'documentDate', 'dueDate', 'currency', 'netMinor', 'vatMinor', 'grossMinor', 'vatRateBasisPoints', 'docType', 'billedToName', 'billedToRegistrationNo'] as const;
export type EditableField = (typeof EDITABLE_FIELDS)[number];

/** A document type a person or the reader named (the stored UNKNOWN is no type). */
export type KnownDocType = Exclude<IncomeInvoiceDocType, 'UNKNOWN'>;

export interface EffectiveFields {
  number: string | null;
  /** YYYY-MM-DD. */
  documentDate: string | null;
  dueDate: string | null;
  currency: string | null;
  /** Minor units of `currency`, as decimal strings. */
  netMinor: string | null;
  vatMinor: string | null;
  grossMinor: string | null;
  vatRateBasisPoints: number | null;
  docType: KnownDocType | null;
  billedToName: string | null;
  billedToRegistrationNo: string | null;
}

/** A person's corrections, as stored in `edited`: only the editable fields, each a value or null. */
export type EditedFields = Partial<EffectiveFields>;

type ReadFields = Partial<IssuedInvoiceReading>;
const valueOf = <T>(field: { value: T } | null | undefined): T | null => field?.value ?? null;

/** What the reader read, per field (null where it read nothing surely, or the item is not read yet). */
function readFieldsOf(record: Pick<IncomeInvoiceRecord, 'read' | 'docType'>): EffectiveFields {
  const read = (record.read ?? {}) as ReadFields;
  return {
    number: valueOf(read.number),
    documentDate: valueOf(read.documentDate),
    dueDate: valueOf(read.dueDate),
    currency: valueOf(read.currency),
    netMinor: valueOf(read.netMinor),
    vatMinor: valueOf(read.vatMinor),
    grossMinor: valueOf(read.grossMinor),
    vatRateBasisPoints: valueOf(read.vatRateBasisPoints),
    docType: record.docType && record.docType !== 'UNKNOWN' ? record.docType : null,
    billedToName: valueOf(read.billedTo?.name),
    billedToRegistrationNo: valueOf(read.billedTo?.registrationNo),
  };
}

/** The fields the person corrected (present in `edited`, even as null). */
export function editedFieldsOf(record: Pick<IncomeInvoiceRecord, 'edited'>): EditableField[] {
  const edited = record.edited ?? {};
  return EDITABLE_FIELDS.filter((field) => Object.hasOwn(edited, field));
}

/** `edited ?? read`, per field. */
export function effectiveFieldsOf(record: Pick<IncomeInvoiceRecord, 'read' | 'docType' | 'edited'>): EffectiveFields {
  const fields = readFieldsOf(record);
  const edited = (record.edited ?? {}) as EditedFields;
  for (const field of editedFieldsOf(record)) (fields as unknown as Record<string, unknown>)[field] = edited[field] ?? null;
  return fields;
}

/** The stored `edited` after a PATCH: the earlier corrections, with the ones sent laid over them. */
export function mergedEdits(current: JsonObject | null, sent: EditedFields): JsonObject {
  const merged: Record<string, unknown> = { ...(current ?? {}) };
  for (const field of EDITABLE_FIELDS) if (Object.hasOwn(sent, field)) merged[field] = sent[field] ?? null;
  return merged as JsonObject;
}

/** Who issued it, as read (never corrected: it is the business itself, or a supplier's bill flagged `billToYou`). */
export function issuerOf(record: Pick<IncomeInvoiceRecord, 'read'>): { name: string | null; registrationNo: string | null } {
  const read = (record.read ?? {}) as ReadFields;
  return { name: valueOf(read.issuer?.name), registrationNo: valueOf(read.issuer?.registrationNo) };
}

/** The reader flagged the VAT rate as neither 0 nor the jurisdiction's standard rate: the person confirms it. */
export function rateUnusualOf(record: Pick<IncomeInvoiceRecord, 'read'>): boolean {
  return Boolean((record.read as ReadFields | null)?.rateUnusual);
}

/** MUT-2210: the reader found a draft mark / a «copy true to original» mark (older reads carry neither). */
export function draftOf(record: Pick<IncomeInvoiceRecord, 'read'>): boolean {
  return Boolean((record.read as ReadFields | null)?.draft);
}
export function copyOf(record: Pick<IncomeInvoiceRecord, 'read'>): boolean {
  return Boolean((record.read as ReadFields | null)?.copy);
}

/** The document types a walk-in sale arrives as: a receipt, an invoice-receipt, or the day's Z report. */
export const WALK_IN_TYPES: ReadonlySet<KnownDocType> = new Set(['RECEIPT', 'INVOICE_RECEIPT', 'DAILY_SUMMARY']);

/**
 * MUT-507 (plan: Daily totals): the key `daily:<date>:<currency>` of a To-review walk-in sale (no billed-to name or
 * registration, a receipt, an invoice-receipt or a Z report, its day and currency known), which the review offers to
 * approve together as the day's one entry. Null for anything else.
 */
export function dailyGroupOf(record: Pick<IncomeInvoiceRecord, 'status' | 'read' | 'docType' | 'edited'>): string | null {
  if (record.status !== 'TO_REVIEW') return null;
  const f = effectiveFieldsOf(record);
  if (f.billedToName || f.billedToRegistrationNo || !f.docType || !WALK_IN_TYPES.has(f.docType) || !f.documentDate || !f.currency) return null;
  return `daily:${f.documentDate}:${f.currency}`;
}

/** MUT-2793: the VAT rate the approval would take for a sale: 0 with no VAT, else the stated one, else from net and VAT. Null when it can't say. */
function saleRateOf(f: EffectiveFields): number | null {
  const minor = (value: string | null) => (value !== null && /^\d+$/.test(value) ? BigInt(value) : null);
  const [gross, net, vat] = [minor(f.grossMinor), minor(f.netMinor), minor(f.vatMinor)];
  if (net === null && vat === null) return 0;
  const tax = vat ?? (gross !== null && net !== null ? gross - net : null);
  if (tax === null) return null;
  if (tax === 0n) return 0;
  const base = net ?? (gross !== null ? gross - tax : null);
  return f.vatRateBasisPoints ?? (base !== null && base > 0n ? Number(roundHalfUpDiv(tax * 10_000n, base)) : null);
}

/** MUT-2793: the day's receipts To review offers as one row: one day, currency and VAT rate. */
export interface DayTotalOfPaper {
  date: string;
  currency: string;
  vatRateBasisPoints: number | null;
  count: number;
  totalMinor: string;
  /** False when a paper of the row has no amount yet: the total is short. */
  complete: boolean;
  /** Every paper of the row, what one approval takes. */
  ids: string[];
}

/** A walk-in receipt's row, by the paper's id, over every To-review item. A Z report stays alone and has none. */
export function dayTotalsOf(items: readonly IncomeInvoiceRecord[]): Map<string, DayTotalOfPaper> {
  const rows = new Map<string, DayTotalOfPaper>();
  const byPaper = new Map<string, DayTotalOfPaper>();
  for (const item of items) {
    const f = effectiveFieldsOf(item);
    if (!dailyGroupOf(item) || item.billToYou || f.docType === 'DAILY_SUMMARY') continue;
    const rate = saleRateOf(f);
    // With no VAT, a tax document is a zero-rated sale and any other is outside VAT: the approval never mixes them.
    const key = `${f.documentDate}:${f.currency}:${rate}:${rate === 0 && f.docType === 'INVOICE_RECEIPT'}`;
    const row = rows.get(key) ?? { date: f.documentDate!, currency: f.currency!, vatRateBasisPoints: rate, count: 0, totalMinor: '0', complete: true, ids: [] };
    row.count += 1;
    row.ids.push(item.id);
    if (f.grossMinor && /^\d+$/.test(f.grossMinor)) row.totalMinor = (BigInt(row.totalMinor) + BigInt(f.grossMinor)).toString();
    else row.complete = false;
    rows.set(key, row);
    byPaper.set(item.id, row);
  }
  return byPaper;
}

export interface DailyGroupTotal {
  key: string;
  date: string;
  currency: string;
  count: number;
  /** The sum of the gross amounts read or corrected, in minor units. */
  totalMinor: string;
  /** False when an item of the group has no amount yet (still reading, or not read): the total is short. */
  complete: boolean;
}

/** The totals of the groups `keys`, over every To-review item `items` (the server's sum, never the client's). */
export function dailyGroupTotals(items: readonly IncomeInvoiceRecord[], keys: ReadonlySet<string>): DailyGroupTotal[] {
  const groups = new Map<string, DailyGroupTotal & { sum: bigint }>();
  for (const item of items) {
    const key = dailyGroupOf(item);
    if (!key || !keys.has(key)) continue;
    const [, date = '', currency = ''] = key.split(':');
    const group = groups.get(key) ?? { key, date, currency, count: 0, totalMinor: '0', complete: true, sum: 0n };
    const gross = effectiveFieldsOf(item).grossMinor;
    group.count += 1;
    if (gross && /^\d+$/.test(gross)) group.sum += BigInt(gross);
    else group.complete = false;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => (a.key < b.key ? -1 : 1)).map(({ sum, ...group }) => ({ ...group, totalMinor: sum.toString() }));
}

/** A supplier's bill the reader flagged is money out; any other read copy is money in; an unread one lacks its direction. */
export function invoiceDirectionOf(r: Pick<IncomeInvoiceRecord, 'billToYou' | 'docType' | 'read' | 'edited'>): 'IN' | 'OUT' | 'UNKNOWN' {
  if (r.billToYou) return 'OUT';
  return effectiveFieldsOf(r).docType ? 'IN' : 'UNKNOWN';
}

/** Counts To-review copies by direction, from the same rule the rows use. The stores' `directionCounts` run it over three columns. */
export function directionCountsOf(rows: ReadonlyArray<Pick<IncomeInvoiceRecord, 'billToYou' | 'docType' | 'read' | 'edited'>>): IncomeInvoiceDirectionCounts {
  const counts = { out: 0, in: 0, unknown: 0 };
  for (const r of rows) {
    const direction = invoiceDirectionOf(r);
    if (direction === 'OUT') counts.out += 1;
    else if (direction === 'IN') counts.in += 1;
    else counts.unknown += 1;
  }
  return counts;
}

