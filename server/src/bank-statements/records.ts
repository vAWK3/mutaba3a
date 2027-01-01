import type { IsoDate } from '../dates.js';
import type { Currency } from '../money.js';
import type { LedgerStore, StatementChoiceRecord, StatementRowKeyRecord } from '../repositories/ports.js';
import { rowKeyHash } from './suggest.js';
import type { StatementReading } from './types.js';

/**
 * MUT-2550: a confirmed statement opened again: every row and the record it became, from the row keys Confirm stored
 * (MUT-1135). Reads only; a row's record is looked up in the profile the row went to (MUT-1358), and only where the
 * caller may read it. A record deleted or reversed since is null.
 */

export interface StatementRecord {
  kind: 'expense' | 'income';
  id: string;
  profileId: string;
  date: IsoDate;
  name: string | null;
  amountMinor: bigint;
  currency: Currency;
}

export interface StatementRowOutcome {
  rowKey: string;
  date: string;
  description: string;
  /** Signed from the account holder's side; a row whose sign the reader could not read takes the person's choice, else is as read. */
  amountMinor: bigint;
  currency: Currency;
  /** What Confirm did with the row; null when nothing is stored for it. */
  outcome: StatementRowKeyRecord['entryKind'] | null;
  record: StatementRecord | null;
}

/** Looked up this many at a time: a statement has up to 2,000 rows. */
const LOOKUP_BATCH = 25;

async function recordOf(store: LedgerStore, profileId: string, kind: StatementRecord['kind'], id: string): Promise<StatementRecord | null> {
  if (kind === 'income') {
    // MUT-2558: a corrected payment is its replacement, however many times it was corrected.
    let payment = await store.payments.getById(profileId, id);
    while (payment?.status === 'REVERSED') payment = await store.payments.findReplacedBy(profileId, payment.id);
    if (!payment) return null;
    const customer = payment.customerId ? await store.customers.getById(profileId, payment.customerId) : null;
    return { kind: 'income', id: payment.id, profileId, date: payment.receivedOn, name: customer?.name ?? payment.notes, amountMinor: payment.amountMinor, currency: payment.currency as Currency };
  }
  const expense = await store.expenses.getById(profileId, id);
  if (!expense) return null;
  return { kind: 'expense', id, profileId, date: expense.occurredOn, name: expense.vendor, amountMinor: expense.amountMinor, currency: expense.currency as Currency };
}

export async function statementRows(
  store: LedgerStore,
  input: { uploadProfileId: string; reading: StatementReading; choices: ReadonlyMap<string, StatementChoiceRecord>; readableProfileIds: ReadonlySet<string>; canReadPayments: boolean },
): Promise<StatementRowOutcome[]> {
  const { uploadProfileId, reading, choices, readableProfileIds, canReadPayments } = input;
  const rows = [
    ...reading.transactions.map((t) => ({ rowKey: t.rowKey, date: t.date, description: t.description, amountMinor: BigInt(t.amountMinor), currency: t.currency })),
    ...(reading.undecided ?? []).map((u) => ({
      rowKey: u.rowKey, date: u.date, description: u.description, currency: u.currency,
      amountMinor: choices.get(u.rowKey)?.sign === 'OUT' ? -BigInt(u.amountMinor) : BigInt(u.amountMinor),
    })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const profileOf = (rowKey: string) => choices.get(rowKey)?.targetProfileId ?? uploadProfileId;

  const byProfile = new Map<string, string[]>();
  for (const r of rows) byProfile.set(profileOf(r.rowKey), [...(byProfile.get(profileOf(r.rowKey)) ?? []), rowKeyHash(r.rowKey)]);
  const entries = new Map<string, { entryKind: StatementRowKeyRecord['entryKind']; entryId: string | null }>();
  for (const [profileId, hashes] of byProfile) {
    for (const e of await store.bankStatementReads.rowEntries(profileId, hashes)) entries.set(`${profileId}:${e.rowKeySha256}`, e);
  }

  // MUT-2768: a row with no choice that was found already in another profile is recorded there.
  const unplaced = rows.filter((r) => !choices.get(r.rowKey)?.targetProfileId && !entries.has(`${uploadProfileId}:${rowKeyHash(r.rowKey)}`));
  const foundIn = new Map<string, string>();
  if (unplaced.length > 0) {
    for (const profileId of readableProfileIds) {
      if (profileId === uploadProfileId) continue;
      for (const e of await store.bankStatementReads.rowEntries(profileId, unplaced.map((r) => rowKeyHash(r.rowKey)))) {
        entries.set(`${profileId}:${e.rowKeySha256}`, e);
        foundIn.set(e.rowKeySha256, profileId);
      }
    }
  }

  const out: StatementRowOutcome[] = [];
  for (let at = 0; at < rows.length; at += LOOKUP_BATCH) {
    out.push(
      ...(await Promise.all(
        rows.slice(at, at + LOOKUP_BATCH).map(async (row): Promise<StatementRowOutcome> => {
          const profileId = foundIn.get(rowKeyHash(row.rowKey)) ?? profileOf(row.rowKey);
          const entry = entries.get(`${profileId}:${rowKeyHash(row.rowKey)}`);
          // MUT-2558: money in that was linked is a recorded payment, money out an expense.
          const kind = entry?.entryKind === 'income' || (entry?.entryKind === 'link' && row.amountMinor > 0n) ? 'income' : 'expense';
          const readable = readableProfileIds.has(profileId) && (kind === 'expense' || canReadPayments);
          const record = entry?.entryId && readable ? await recordOf(store, profileId, kind, entry.entryId) : null;
          return { ...row, outcome: entry?.entryKind ?? null, record };
        }),
      )),
    );
  }
  return out;
}

export const serializeRowOutcome = (r: StatementRowOutcome) => ({
  rowKey: r.rowKey,
  date: r.date,
  description: r.description,
  amountMinor: r.amountMinor.toString(),
  currency: r.currency,
  outcome: r.outcome,
  record: r.record
    ? { kind: r.record.kind, id: r.record.id, profileId: r.record.profileId, date: r.record.date, name: r.record.name, amountMinor: r.record.amountMinor.toString(), currency: r.record.currency }
    : null,
});
