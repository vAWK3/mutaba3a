import { createHash, randomUUID } from 'node:crypto';
import { closedMonthAmong, PeriodClosed } from '../close/period.js';
import { todayIn } from '../dates.js';
import { convertMinor } from '../issuing/fx.js';
import { currencyExponent, type Currency } from '../money.js';
import { impliedRate, type PostingRate } from './fx.js';
import {
  DIMENSION_KEYS, refKey, SOURCE_TYPES, type AccountChoice, type GlEntry, type GlEntryDraft, type GlLine, type LineDimensions, type PostedEntry, type Posting, type Proposal,
  type ProposedLine, type SourceRef, type SourceRule,
} from './journal.js';
import { resolveAccount } from './mappings.js';
import type { ChartSnapshot, GlBooks } from './records.js';

/**
 * MUT-1281 (ADR-564 d2, d5, d6; general-ledger.md T6): one path from a record to the journal, called inside the record's own
 * write. `syncSources` compares what each record's rule proposes now with its live entry, then posts nothing, a reversal, or
 * a reversal and a new entry; so create, edit, delete, approve, reject and reverse all post the same way, and running it
 * again changes nothing. A posted entry is never edited.
 *
 * The comparison is of the proposal (`fingerprintOf`), not of the posted lines: a mapping changed since, or a rate published
 * since, does not re-post a record nobody touched.
 */

/** The journal inside one transaction. Both stores implement it; every invariant they share is checked here first. */
export interface JournalTx {
  /** One indexed read; null: the profile keeps no books. */
  books(organizationId: string): Promise<GlBooks | null>;
  /** Serialises this profile's postings and month close until the transaction ends. Taken after the write's own locks. */
  lock(organizationId: string): Promise<{ closedThroughMonth: string | null; timezone: string }>;
  chart(organizationId: string): Promise<Pick<ChartSnapshot, 'accounts' | 'mappings'>>;
  /** The record's SOURCE entry that no reversal undid. */
  liveEntry(organizationId: string, ref: SourceRef): Promise<GlEntry | null>;
  /** How many SOURCE entries the record ever had. */
  postings(organizationId: string, ref: SourceRef): Promise<number>;
  /** Inserts it with the next number of its year. */
  insert(draft: GlEntryDraft): Promise<GlEntry>;
  /** MUT-1284: every record's SOURCE entry that no reversal undid. */
  liveEntries(organizationId: string): Promise<GlEntry[]>;
  /** MUT-1284: debits and credits of these accounts in their lines' original currencies, over all dates. */
  originalTotals(organizationId: string, accountIds: readonly string[]): Promise<OriginalTotal[]>;
  rate(from: Currency, home: Currency, date: string): Promise<PostingRate | null>;
  /** MUT-1290: how many partner events wait for a mapping. */
  heldEvents(organizationId: string): Promise<number>;
}

export interface OriginalTotal {
  accountId: string;
  currency: string;
  debitMinorOriginal: bigint;
  creditMinorOriginal: bigint;
}

export interface SyncOptions {
  at: Date;
  /** MUT-1283's replay: it alone posts into closed months (those records were locked before the books existed). */
  replay?: boolean;
}

export interface SyncResult {
  posted: PostedEntry[];
  /** Records left as they were because no exchange rate was ever stored for their currency. Books check finds them. */
  withoutRate: SourceRef[];
}

const RANK = new Map(SOURCE_TYPES.map((type, i) => [type, i]));

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const choiceKey = (to: AccountChoice) => ('accountId' in to ? to.accountId : 'role' in to ? to.role : `${to.map}:${to.key}:${to.paymentAccountKind ?? ''}`);
const dimensionsOf = (line: { dimensions?: LineDimensions | undefined }) => DIMENSION_KEYS.map((key) => line.dimensions?.[key] ?? null);

/**
 * Two halves of 32: the event itself (its date, accounts and amounts), then what it settles and who it is about. Only the
 * second half may still change once the entry's month is closed. `documentRef` is in neither: issuing a document for money
 * already posted moves no money.
 */
export function fingerprintOf(proposal: Proposal): string {
  const lines = proposal.lines.filter((l) => l.amountMinor !== 0n);
  const amounts = (l: ProposedLine) => [choiceKey(l.to), l.side, String(l.amountMinor), l.currency, l.homeMinor === undefined ? null : String(l.homeMinor)];
  const event = [proposal.entryDate, proposal.fixedRate?.rate ?? null, lines.filter((l) => !l.settles).map(amounts)];
  return digest(event) + digest([lines.filter((l) => l.settles).map(amounts), lines.map(dimensionsOf)]);
}
const sameEvent = (a: string | null, b: string) => a !== null && a.slice(0, 32) === b.slice(0, 32);

const FULL_DIMENSIONS = (dimensions: LineDimensions | undefined): Required<LineDimensions> => ({
  customerId: null, vendorId: null, projectId: null, employeeId: null, paymentAccountId: null, branchKey: null, deviceKey: null,
  ...Object.fromEntries(Object.entries(dimensions ?? {}).filter(([, value]) => value !== undefined)),
});

type Chart = Pick<ChartSnapshot, 'accounts' | 'mappings'>;

function accountIdOf(chart: Chart, to: AccountChoice): string {
  if ('accountId' in to) return to.accountId;
  const account = 'role' in to ? chart.accounts.find((a) => a.systemRole === to.role) : resolveAccount(chart, to.map, to.key, to.paymentAccountKind);
  if (!account) throw new Error(`general ledger: no account for ${choiceKey(to)}`);
  return account.id;
}

/** The proposal in home currency, balanced. Null: a rate it needs was never stored. */
export async function linesOf(tx: JournalTx, chart: Chart, home: Currency, proposal: Proposal): Promise<GlLine[] | null> {
  const rates = new Map<string, { rate: string; source: string; date: string | null } | null>();
  const rateOf = async (currency: string) => {
    if (proposal.fixedRate) return proposal.fixedRate;
    if (!rates.has(currency)) rates.set(currency, await tx.rate(currency as Currency, home, proposal.entryDate));
    return rates.get(currency) ?? null;
  };
  const lines: GlLine[] = [];
  let gap = 0n;
  let foreign = false;
  const push = (line: Omit<GlLine, 'lineNo' | 'debitMinor' | 'creditMinor' | 'memo'>, side: ProposedLine['side'], homeMinor: bigint) => {
    gap += side === 'DEBIT' ? homeMinor : -homeMinor;
    lines.push({ ...line, lineNo: lines.length + 1, debitMinor: side === 'DEBIT' ? homeMinor : 0n, creditMinor: side === 'CREDIT' ? homeMinor : 0n, memo: null });
  };
  for (const line of proposal.lines) {
    if (line.amountMinor === 0n) continue;
    if (line.amountMinor < 0n) throw new Error('general ledger: a proposed line below zero');
    const base = { accountId: accountIdOf(chart, line.to), originalMinor: line.amountMinor, originalCurrency: line.currency, ...FULL_DIMENSIONS(line.dimensions) };
    if (line.currency === home) {
      push({ ...base, rate: '1.00000000', rateSource: null, rateDate: null }, line.side, line.amountMinor);
      continue;
    }
    foreign = true;
    if (line.homeMinor !== undefined) {
      if (line.homeMinor > 0n) push({ ...base, rate: impliedRate(line.homeMinor, line.amountMinor, currencyExponent(home), currencyExponent(line.currency as Currency)), rateSource: 'record', rateDate: null }, line.side, line.homeMinor);
      continue;
    }
    const found = await rateOf(line.currency);
    if (!found) return null;
    const homeMinor = convertMinor(line.amountMinor, found.rate, line.currency, home);
    // Under half an agora: worth nothing in the books.
    if (homeMinor > 0n) push({ ...base, rate: found.rate, rateSource: found.source, rateDate: found.date }, line.side, homeMinor);
  }
  if (gap !== 0n) {
    // In one currency a rule that does not balance is a bug: refuse the write rather than hide it.
    if (!foreign || (proposal.gap === 'ROUNDING' && (gap < 0n ? -gap : gap) > BigInt(lines.length))) throw new Error('general ledger: a rule proposed lines that do not balance');
    const minor = gap < 0n ? -gap : gap;
    push({ accountId: accountIdOf(chart, { role: proposal.gap }), originalMinor: minor, originalCurrency: home, rate: '1.00000000', rateSource: null, rateDate: null, ...FULL_DIMENSIONS(undefined) }, gap > 0n ? 'CREDIT' : 'DEBIT', minor);
  }
  return lines;
}

const mirrored = (line: GlLine): GlLine => ({ ...line, debitMinor: line.creditMinor, creditMinor: line.debitMinor });

/** The reversal of an entry, dated `entryDate`: the same lines, sides swapped. */
export function reversalOf(entry: GlEntry, entryDate: string, at: Date, actor: Pick<GlEntry, 'actorType' | 'actorId'>): GlEntryDraft {
  const { sourceType, sourceId, sourceVersion, documentRef, organizationId, partnerEventId } = entry;
  return { id: randomUUID(), organizationId, entryDate, kind: 'REVERSAL', sourceType, sourceId, sourceVersion, sourceKey: null, fingerprint: null, reversalOfId: entry.id, documentRef, memo: null, ...actor, partnerEventId, postedAt: at, lines: entry.lines.map(mirrored) };
}

/** Records post as the system: who wrote the record is on the record and in the audit log. */
const BY_THE_BOOKS = { actorType: 'SYSTEM', actorId: null } as const;

/** Brings the journal in step with each record. Refs are of one profile; nothing happens on a profile with no books. */
export async function syncSources(tx: JournalTx, posting: Posting, organizationId: string, refs: readonly SourceRef[], options: SyncOptions): Promise<SyncResult> {
  const result: SyncResult = { posted: [], withoutRate: [] };
  if (refs.length === 0) return result;
  const books = await tx.books(organizationId);
  if (!books) return result;
  const { closedThroughMonth, timezone } = await tx.lock(organizationId);
  const chart = await tx.chart(organizationId);
  const today = todayIn(timezone, options.at);
  const { template } = books;
  const home = books.homeCurrency as Currency;
  const isClosed = (date: string) => !options.replay && closedMonthAmong(closedThroughMonth, [date]) !== null;

  const waiting = new Map<string, { ref: SourceRef; dependent: boolean }>(refs.map((ref) => [refKey(ref), { ref, dependent: false }]));
  const done = new Set<string>();
  while (waiting.size > 0) {
    const [key, next] = [...waiting].reduce((a, b) => (RANK.get(b[1].ref.type)! < RANK.get(a[1].ref.type)! ? b : a));
    waiting.delete(key);
    done.add(key);
    if (!(await syncOne(next.ref, next.dependent))) continue;
    for (const ref of await posting.reader.dependents(organizationId, next.ref)) {
      if (!done.has(refKey(ref)) && !waiting.has(refKey(ref))) waiting.set(refKey(ref), { ref, dependent: true });
    }
  }
  return result;

  /** True when the record's entry changed. */
  async function syncOne(ref: SourceRef, dependent: boolean): Promise<boolean> {
    const rule = posting.rules[ref.type] as SourceRule<unknown> | undefined;
    if (!rule) return false;
    const snapshot = await posting.reader.load(organizationId, ref);
    const live = await tx.liveEntry(organizationId, ref);
    const needed = new Map<string, GlEntry | null>();
    if (snapshot !== null) for (const need of rule.needs?.(snapshot) ?? []) needed.set(refKey(need), await tx.liveEntry(organizationId, need));
    const proposal = snapshot === null ? null : rule.propose(snapshot, { homeCurrency: home, template, live, entryOf: (r) => needed.get(refKey(r)) ?? null });
    const fingerprint = proposal ? fingerprintOf(proposal) : null;
    if ((live?.fingerprint ?? null) === fingerprint) return false;

    let entry: GlEntryDraft | null = null;
    if (proposal && fingerprint) {
      let entryDate = proposal.entryDate;
      if (isClosed(entryDate)) {
        // The money moved in a closed month. What it settles may still change: that difference is this month's adjustment.
        if (live && (dependent || sameEvent(live.fingerprint, fingerprint))) entryDate = today;
        // A record nobody touched and never posted: the replay's or books check's to find, not a reason to refuse this write.
        else if (dependent) return false;
        else throw new PeriodClosed(closedMonthAmong(closedThroughMonth, [entryDate])!, closedThroughMonth!);
      }
      // The rate stays the day the money moved, also when the entry is dated later.
      const lines = await linesOf(tx, chart, home, proposal);
      if (!lines) {
        result.withoutRate.push(ref);
        return false;
      }
      if (lines.length >= 2) {
        const nth = (await tx.postings(organizationId, ref)) + 1;
        entry = {
          id: randomUUID(), organizationId, entryDate, kind: 'SOURCE', sourceType: ref.type, sourceId: ref.id, sourceVersion: proposal.sourceVersion ?? null, sourceKey: `${refKey(ref)}:${nth}`,
          fingerprint, reversalOfId: null, documentRef: proposal.documentRef ?? null, memo: null, ...BY_THE_BOOKS, partnerEventId: null, postedAt: options.at, lines,
        };
      }
    }
    if (!live && !entry) return false;
    if (live) await write(reversalOf(live, isClosed(live.entryDate) ? today : live.entryDate, options.at, BY_THE_BOOKS), ref);
    if (entry) await write(entry, ref);
    return true;
  }

  async function write(draft: GlEntryDraft, ref: SourceRef): Promise<void> {
    const { id, kind } = await tx.insert(draft);
    result.posted.push({ id, kind, sourceType: ref.type });
  }
}

/** The invariants the database also holds (migration mut1281_gl_journal): the memory journal refuses the same entries. */
export function assertBalanced(lines: readonly Pick<GlLine, 'debitMinor' | 'creditMinor'>[]): void {
  if (lines.length < 2) throw new Error('gl_entries: an entry has at least two lines');
  let sum = 0n;
  for (const { debitMinor, creditMinor } of lines) {
    if (!((debitMinor > 0n && creditMinor === 0n) || (creditMinor > 0n && debitMinor === 0n))) throw new Error('gl_lines: exactly one of debit and credit is above zero');
    sum += debitMinor - creditMinor;
  }
  if (sum !== 0n) throw new Error('gl_entries: debits and credits differ');
}
