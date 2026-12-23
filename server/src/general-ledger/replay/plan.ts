import { randomUUID } from 'node:crypto';
import { currencyExponent, type Currency } from '../../money.js';
import { impliedRate } from '../fx.js';
import { SOURCE_TYPES, type DatedRef, type GlEntry, type GlEntryDraft, type GlLine } from '../journal.js';
import type { GlAccount, GlBooks } from '../records.js';
import { OPENING_KEY } from './records.js';

/** MUT-1283: the replay's order and its opening entry. Pure. */
export type ReplayKey = [date: string, rank: number, id: string];
const RANK = new Map<string, number>(SOURCE_TYPES.map((type, i) => [type, i]));
export const replayKey = (ref: DatedRef): ReplayKey => [ref.date, RANK.get(ref.type)!, ref.id];
const compare = (a: ReplayKey, b: ReplayKey) => a[0].localeCompare(b[0]) || a[1] - b[1] || a[2].localeCompare(b[2]);

/** By day; within a day a record comes after the ones it may settle. */
export const inReplayOrder = (refs: readonly DatedRef[]): DatedRef[] => [...refs].sort((a, b) => compare(replayKey(a), replayKey(b)));
export const after = (refs: readonly DatedRef[], key: ReplayKey | null): DatedRef[] => (key ? refs.filter((r) => compare(replayKey(r), key) > 0) : [...refs]);

/** The days whose rates the records need. */
export const foreignDays = (refs: readonly DatedRef[], home: string): string[] => [...new Set(refs.filter((r) => r.currencies.some((c) => c !== home)).map((r) => r.date))].sort();

interface Sum {
  line: GlLine;
  debit: { home: bigint; original: bigint };
  credit: { home: bigint; original: bigint };
}
const BY_PERSON = new Set(['CUSTOMERS_CONTROL', 'SUPPLIERS_CONTROL']);

/**
 * One entry on the opening day: per account and original currency (and, on the control accounts, per customer or supplier)
 * what all earlier records left there. Null: they left nothing.
 */
export function openingEntryOf(books: GlBooks, accounts: readonly GlAccount[], records: readonly GlEntry[], at: Date): GlEntryDraft | null {
  const roles = new Map(accounts.map((a) => [a.id, a.systemRole]));
  const sums = new Map<string, Sum>();
  for (const line of records.flatMap((r) => r.lines)) {
    const person = BY_PERSON.has(roles.get(line.accountId) ?? '') ? { customerId: line.customerId, vendorId: line.vendorId } : { customerId: null, vendorId: null };
    const key = JSON.stringify([line.accountId, line.originalCurrency, person.customerId, person.vendorId]);
    const sum = sums.get(key) ?? {
      line: { ...line, ...person, projectId: null, employeeId: null, paymentAccountId: null, branchKey: null, deviceKey: null, memo: null },
      debit: { home: 0n, original: 0n }, credit: { home: 0n, original: 0n },
    };
    const side = line.debitMinor > 0n ? sum.debit : sum.credit;
    side.home += line.debitMinor + line.creditMinor;
    side.original += line.originalMinor;
    sums.set(key, sum);
  }

  const code = new Map(accounts.map((a) => [a.id, a.code]));
  const lines: GlLine[] = [];
  const push = (base: GlLine, home: bigint, original: bigint, side: 'debit' | 'credit') => {
    const currency = base.originalCurrency;
    const foreign = currency !== books.homeCurrency;
    lines.push({
      ...base, lineNo: lines.length + 1, debitMinor: side === 'debit' ? home : 0n, creditMinor: side === 'credit' ? home : 0n, originalMinor: original,
      rate: foreign ? impliedRate(home, original, currencyExponent(books.homeCurrency as Currency), currencyExponent(currency as Currency)) : '1.00000000', rateSource: foreign ? 'record' : null, rateDate: null,
    });
  };
  const ordered = [...sums.values()].sort((a, b) => code.get(a.line.accountId)!.localeCompare(code.get(b.line.accountId)!) || a.line.originalCurrency.localeCompare(b.line.originalCurrency));
  for (const { line, debit, credit } of ordered) {
    const home = debit.home - credit.home;
    const original = debit.original - credit.original;
    if (home === 0n && original === 0n) continue;
    if (home > 0n && original > 0n) push(line, home, original, 'debit');
    else if (home < 0n && original < 0n) push(line, -home, -original, 'credit');
    else {
      // Bought at one rate and spent at another: the currency is gone and a difference is left, which one line can't say.
      if (debit.home > 0n) push(line, debit.home, debit.original, 'debit');
      if (credit.home > 0n) push(line, credit.home, credit.original, 'credit');
    }
  }
  if (lines.length === 0) return null;
  return {
    id: randomUUID(), organizationId: books.organizationId, entryDate: books.openingDate!, kind: 'OPENING', sourceType: null, sourceId: null, sourceVersion: null, sourceKey: OPENING_KEY, fingerprint: null,
    reversalOfId: null, documentRef: null, memo: null, actorType: 'SYSTEM', actorId: null, partnerEventId: null, postedAt: at, lines,
  };
}
