import { isIsoDate, type IsoDate } from '../dates.js';
import { noBooksRecordExpected, rowKeyHash } from '../bank-statements/suggest.js';
import type { BankStatementReadRecord, ChequeCursor, LedgerStore, StatementChoiceRecord } from '../repositories/ports.js';
import { monthsBetween } from './reconcile.js';
import type { SnapCheque, SnapCoverage, SnapStatementRow } from './types.js';

/**
 * MUT-1804 (ADR-636): what the reconciliation reads for one profile, from the stores that already hold it (no new
 * query, no migration): its CONFIRMED statement reads in the window with their choices and what Confirm did with each
 * row, and its live cheques. Rows sent to another profile (MUT-1358), rows of a read of unknown kind and rows whose sign
 * was never set are left out; a row seen in two reads counts once (the earlier read's). Never logged.
 */

export type ReconcileStore = {
  bankStatementReads: Pick<LedgerStore['bankStatementReads'], 'listFor' | 'choices' | 'priorRowKeys'>;
  cheques: Pick<LedgerStore['cheques'], 'list'>;
};

/** Reads looked at, newest first (a year of monthly card and bank statements several times over). */
const MAX_READS = 200;
const CHEQUE_PAGE = 100;
const MAX_CHEQUE_PAGES = 20;

const KIND = { card: 'CARD', bank: 'BANK' } as const;

interface RawRow {
  read: BankStatementReadRecord;
  rowKey: string;
  date: string;
  description: string;
  signed: bigint;
  currency: string;
  original: { amountMinor: string; currency: string } | null;
}

function rowsOf(read: BankStatementReadRecord, choices: ReadonlyMap<string, StatementChoiceRecord>, organizationId: string): RawRow[] {
  const reading = read.result!;
  const elsewhere = (key: string) => {
    const target = choices.get(key)?.targetProfileId ?? null;
    return target !== null && target !== organizationId;
  };
  const out: RawRow[] = [];
  for (const t of reading.transactions) {
    if (elsewhere(t.rowKey)) continue;
    out.push({ read, rowKey: t.rowKey, date: choices.get(t.rowKey)?.occurredOn ?? t.date, description: t.description, signed: BigInt(t.amountMinor), currency: t.currency, original: t.original });
  }
  for (const u of reading.undecided ?? []) {
    const sign = choices.get(u.rowKey)?.sign ?? null;
    if (sign === null || elsewhere(u.rowKey)) continue;
    const unsigned = BigInt(u.amountMinor);
    out.push({ read, rowKey: u.rowKey, date: choices.get(u.rowKey)?.occurredOn ?? u.date, description: u.description, signed: sign === 'OUT' ? -unsigned : unsigned, currency: u.currency, original: null });
  }
  return out;
}

export async function loadStatements(store: ReconcileStore, organizationId: string, from: IsoDate): Promise<{ rows: SnapStatementRow[]; coverage: SnapCoverage[] }> {
  const all = await store.bankStatementReads.listFor(organizationId, MAX_READS);
  const reads = all
    .filter((r) => r.status === 'CONFIRMED' && r.result !== null && r.result.kind !== 'unknown' && (r.periodTo ?? r.result.statementDate ?? '9999') >= from)
    .sort((a, b) => (a.confirmedAt?.getTime() ?? 0) - (b.confirmedAt?.getTime() ?? 0) || a.id.localeCompare(b.id));
  const tails = new Set(all.map((r) => r.result?.accountTail ?? null).filter((t): t is string => t !== null));
  const raw: RawRow[] = [];
  const coverage: SnapCoverage[] = [];
  for (const read of reads) {
    const choices = new Map((await store.bankStatementReads.choices(read.id)).map((c) => [c.rowKey, c]));
    const rows = rowsOf(read, choices, organizationId);
    raw.push(...rows);
    const dates = rows.map((r) => r.date).filter(isIsoDate).sort();
    const first = read.periodFrom ?? dates[0];
    const last = read.periodTo ?? dates.at(-1);
    if (first && last) coverage.push({ accountId: read.paymentAccountId ?? null, kind: KIND[read.result!.kind as 'card' | 'bank'], months: monthsBetween(first, last) });
  }
  const entries = new Map((await store.bankStatementReads.priorRowKeys(organizationId, [...new Set(raw.map((r) => rowKeyHash(r.rowKey)))])).map((k) => [k.rowKeySha256, k.entryKind]));
  const seen = new Set<string>();
  const rows: SnapStatementRow[] = [];
  for (const r of raw) {
    const entryKind = entries.get(rowKeyHash(r.rowKey));
    if (!entryKind || seen.has(r.rowKey) || !isIsoDate(r.date) || r.date < from) continue;
    seen.add(r.rowKey);
    const kind = r.read.result!.kind as 'card' | 'bank';
    const direction = r.signed < 0n ? -1 : 1;
    rows.push({
      id: `${r.read.id}:${r.rowKey}`,
      readId: r.read.id,
      rowKey: r.rowKey,
      accountId: r.read.paymentAccountId ?? null,
      kind: KIND[kind],
      date: r.date as IsoDate,
      amountMinor: r.signed < 0n ? -r.signed : r.signed,
      currency: r.currency,
      original: r.original ? { amountMinor: BigInt(r.original.amountMinor) < 0n ? -BigInt(r.original.amountMinor) : BigInt(r.original.amountMinor), currency: r.original.currency } : null,
      direction: direction === -1 ? 'OUT' : 'IN',
      entryKind,
      confirmId: r.read.confirmId ?? null,
      expected: !noBooksRecordExpected({ description: r.description, direction }, kind, r.read.result!.accountTail, tails),
      vendor: r.description || null,
    });
  }
  return { rows, coverage };
}

/** The profile's cheques handed over or dated on or after `from`, every state. */
export async function loadCheques(store: ReconcileStore, organizationId: string, from: IsoDate): Promise<SnapCheque[]> {
  const out: SnapCheque[] = [];
  let cursor: ChequeCursor | null = null;
  for (let i = 0; i < MAX_CHEQUE_PAGES; i += 1) {
    const page = await store.cheques.list(organizationId, {}, { limit: CHEQUE_PAGE, cursor });
    for (const c of page.items) {
      if (c.handedOn < from && c.maturityOn < from) continue;
      out.push({ id: c.id, version: c.version, direction: c.direction, amountMinor: c.amountMinor, currency: c.currency, state: c.state, maturityOn: c.maturityOn, handedOn: c.handedOn, hasImage: c.imageFileId !== null });
    }
    if (!page.nextCursor) break;
    cursor = page.nextCursor;
  }
  return out;
}
