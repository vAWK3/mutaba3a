import { auditLedger, type LedgerFacts } from '../general-ledger/audit.js';
import { assertBalanced, syncSources, type JournalTx, type SyncOptions, type SyncResult } from '../general-ledger/engine.js';
import { isBlended } from '../fx-blend.js';
import { type EcbDayRates, rateFor } from '../general-ledger/fx.js';
import type { ManualJournalTx } from '../general-ledger/manual.js';
import { OPENING_KEY, type ReplayTx } from '../general-ledger/replay/records.js';
import type { PartnerJournalTx, PartnerLedgerEvent } from '../general-ledger/partner-events/records.js';
import type { GlFiscalYear } from '../general-ledger/records.js';
import type { ReportFilter, ReportLine } from '../general-ledger/reports.js';
import { refKey, type EntryCursor, type EntryFilter, type EntryPage, type EntryPaging, type GlEntry, type GlEntryView, type Posting, type SourceRef } from '../general-ledger/journal.js';
import type { MemoryGeneralLedger, MemoryJournalPort } from './memory-general-ledger.js';

interface OpeningRow {
  entry: GlEntry;
  retired: boolean;
}

const newestFirst = (a: EntryCursor, b: EntryCursor) => b.entryDate.localeCompare(a.entryDate) || b.number - a.number;

/**
 * MUT-1281: the journal in memory, for tests and the dev harness: the engine is the server's own, and the database's
 * guarantees (balanced, INSERT-only, gap-free) are kept in code. Local mode never enables it (P2: a signed-out profile keeps
 * no books), so the portal's local chunk carries none of this.
 */
export class MemoryJournal implements MemoryJournalPort {
  readonly #entries = new Map<string, GlEntry[]>();

  readonly #attachments = new Map<string, string[]>();
  /** MUT-1285: closed years, oldest first. */
  readonly #years = new Map<string, GlFiscalYear[]>();
  /** MUT-1283: what earlier records added to the opening entry, by record. */
  readonly #opening = new Map<string, Map<string, OpeningRow>>();
  /** MUT-1290: partner events by profile, in the order they came. */
  readonly #events = new Map<string, PartnerLedgerEvent[]>();

  constructor(
    private readonly ledger: MemoryGeneralLedger,
    private readonly posting: Posting,
  ) {}

  /**
   * All or nothing, as the Postgres transaction: a refusal leaves no entry. Runs of one profile never interleave, because
   * the store's readers resolve at once and callers queue per profile (`MemoryGeneralLedger.sync`).
   */
  async sync(organizationId: string, refs: readonly SourceRef[], options: SyncOptions): Promise<SyncResult> {
    const kept = [...(this.#entries.get(organizationId) ?? [])];
    const opening = new Map(this.#openingOf(organizationId));
    try {
      return await syncSources(this.#tx(), this.posting, organizationId, refs, options);
    } catch (error) {
      this.#entries.set(organizationId, kept);
      this.#opening.set(organizationId, opening);
      throw error;
    }
  }

  audit(organizationId: string): Promise<LedgerFacts | null> {
    return auditLedger(this.#tx(), this.posting, organizationId);
  }

  /** MUT-1286: all or nothing, like `sync`. */
  async manual<T>(organizationId: string, work: (tx: ManualJournalTx) => Promise<T>): Promise<T> {
    const kept = [...this.#of(organizationId)];
    const { facts } = this.ledger;
    const years = this.closedYears(organizationId);
    try {
      return await work({
        ...this.#tx(),
        entry: async (org, id) => this.get(org, id),
        ownIds: async (org, dimension, ids) => new Set(ids.filter((id) => facts.owns(org, dimension, id))),
        linkableAttachments: async (org, ids) => new Set(ids.filter((id) => facts.linkable(org, id))),
        linkAttachments: async (_org, entryId, ids) => void this.#attachments.set(entryId, [...ids].sort()),
        closedYears: async (org) => this.closedYears(org),
        putYear: async (year) => void this.#years.set(year.organizationId, [...this.closedYears(year.organizationId), year].sort((a, b) => a.year - b.year)),
        dropYear: async (org, year) => void this.#years.set(org, this.closedYears(org).filter((y) => y.year !== year)),
        firstYear: async (org) => this.#of(org).reduce<number | null>((first, e) => (first === null || e.fiscalYear < first ? e.fiscalYear : first), null),
        balances: async (org, to) => {
          const sums = new Map<string, bigint>();
          for (const l of this.#of(org).filter((e) => e.entryDate <= to).flatMap((e) => e.lines)) sums.set(l.accountId, (sums.get(l.accountId) ?? 0n) + l.debitMinor - l.creditMinor);
          return [...sums].map(([accountId, balance]) => ({ accountId, balance }));
        },
      });
    } catch (error) {
      this.#entries.set(organizationId, kept);
      this.#years.set(organizationId, years);
      throw error;
    }
  }

  /** MUT-1290: all or nothing, the outbox rows included. */
  async partner<T>(organizationId: string, work: (tx: PartnerJournalTx) => Promise<T>): Promise<T> {
    const kept = [...this.#of(organizationId)];
    const events = this.#events.get(organizationId) ?? [];
    const staged = [...events];
    const outbox: Array<Parameters<PartnerJournalTx['announce']>[0]> = [];
    const find = (match: (e: PartnerLedgerEvent) => boolean) => structuredClone(staged.find(match)) ?? null;
    try {
      const result = await work({
        ...this.#tx(),
        entry: async (org, id) => this.get(org, id),
        event: async (_org, provider, eventId) => find((e) => e.provider === provider && e.eventId === eventId),
        eventById: async (_org, id) => find((e) => e.id === id),
        successorOf: async (_org, id) => find((e) => e.supersedesId === id),
        saveEvent: async (event) => {
          const at = staged.findIndex((e) => e.id === event.id);
          staged.splice(at < 0 ? staged.length : at, at < 0 ? 0 : 1, structuredClone(event));
        },
        announce: async (event) => void outbox.push(event),
      });
      this.#events.set(organizationId, staged);
      for (const event of outbox) this.ledger.facts.announce(event);
      return result;
    } catch (error) {
      this.#entries.set(organizationId, kept);
      throw error;
    }
  }

  closedYears(organizationId: string): GlFiscalYear[] {
    return [...(this.#years.get(organizationId) ?? [])];
  }

  heldPartnerEvents(organizationId: string): PartnerLedgerEvent[] {
    return structuredClone((this.#events.get(organizationId) ?? []).filter((e) => e.status === 'HELD'));
  }

  /** MUT-1283: all or nothing, like `sync`. */
  async replay<T>(organizationId: string, work: (tx: Omit<ReplayTx, 'activate'>) => Promise<T>): Promise<T> {
    const kept = [...this.#of(organizationId)];
    const opening = new Map(this.#openingOf(organizationId));
    try {
      return await work({
        ...this.#tx(),
        posting: this.posting,
        everyOpeningRecord: async (org) => [...this.#openingOf(org).values()].map((r) => r.entry),
        hasOpeningEntry: async (org) => this.#of(org).some((e) => e.sourceKey === OPENING_KEY),
      });
    } catch (error) {
      this.#entries.set(organizationId, kept);
      this.#opening.set(organizationId, opening);
      throw error;
    }
  }

  #openingOf(organizationId: string): Map<string, OpeningRow> {
    const rows = this.#opening.get(organizationId) ?? new Map<string, OpeningRow>();
    this.#opening.set(organizationId, rows);
    return rows;
  }

  #of(organizationId: string): GlEntry[] {
    const entries = this.#entries.get(organizationId) ?? [];
    this.#entries.set(organizationId, entries);
    return entries;
  }

  #tx(): JournalTx {
    const sourced = (organizationId: string, ref: SourceRef) => this.#of(organizationId).filter((e) => e.kind === 'SOURCE' && e.sourceType === ref.type && e.sourceId === ref.id);
    return {
      books: async (organizationId) => (await this.ledger.read(organizationId)).books,
      lock: async (organizationId) => this.ledger.facts.closeOf(organizationId),
      chart: (organizationId) => this.ledger.read(organizationId),
      liveEntry: async (organizationId, ref) => sourced(organizationId, ref).find((e) => !this.#reversalOf(organizationId, e.id)) ?? null,
      liveEntries: async (organizationId) => this.#of(organizationId).filter((e) => e.kind === 'SOURCE' && e.sourceType !== null && !this.#reversalOf(organizationId, e.id)),
      originalTotals: async (organizationId, accountIds) =>
        this.#of(organizationId).flatMap((e) => e.lines).filter((l) => accountIds.includes(l.accountId)).map((l) => ({
          accountId: l.accountId, currency: l.originalCurrency, debitMinorOriginal: l.debitMinor > 0n ? l.originalMinor : 0n, creditMinorOriginal: l.creditMinor > 0n ? l.originalMinor : 0n,
        })),
      postings: async (organizationId, ref) => sourced(organizationId, ref).length,
      insert: async (draft) => {
        assertBalanced(draft.lines);
        const fiscalYear = Number(draft.entryDate.slice(0, 4));
        const entries = this.#of(draft.organizationId);
        const entry: GlEntry = Object.freeze({ ...draft, fiscalYear, number: entries.filter((e) => e.fiscalYear === fiscalYear).length + 1 });
        entries.push(entry);
        return entry;
      },
      openingRecord: async (organizationId, ref) => {
        const row = this.#openingOf(organizationId).get(refKey(ref));
        return row && !row.retired ? row.entry : null;
      },
      openingRecords: async (organizationId) => [...this.#openingOf(organizationId).values()].filter((r) => !r.retired).map((r) => r.entry),
      putOpeningRecord: async (organizationId, ref, entry) => {
        const rows = this.#openingOf(organizationId);
        if (entry) rows.set(refKey(ref), { entry: { ...entry, sourceKey: null, fiscalYear: Number(entry.entryDate.slice(0, 4)), number: 0 }, retired: false });
        else rows.delete(refKey(ref));
      },
      retireOpeningRecord: async (organizationId, ref) => {
        const rows = this.#openingOf(organizationId);
        rows.set(refKey(ref), { ...rows.get(refKey(ref))!, retired: true });
      },
      heldEvents: async (organizationId) => this.heldPartnerEvents(organizationId).length,
      rate: async (from, home, date) => {
        const days = [...this.ledger.facts.fxDaily()];
        const day = nearest([...new Set(days.filter((r) => r.base === 'EUR').map((r) => r.date))], date);
        const per = (quote: string) => days.find((r) => r.date === day && r.base === 'EUR' && r.quote === quote);
        const [usd, ils, gbp] = [per('USD'), per('ILS'), per('GBP')];
        const blend: NonNullable<EcbDayRates['blend']> = {};
        for (const quote of [from, home].filter(isBlended)) {
          const rows = days.filter((r) => r.base === 'USD' && r.quote === quote);
          const at = nearest(rows.map((r) => r.date), date);
          const row = rows.find((r) => r.date === at);
          if (row) blend[quote] = { perUsd: row.rate, publishedOn: row.publishedOn };
        }
        const boiRows = [...this.ledger.facts.representativeRates()].filter((r) => r.currency === from);
        const boiDay = nearest(boiRows.map((r) => r.publishedOn), date);
        const boi = boiRows.find((r) => r.publishedOn === boiDay);
        return rateFor({ ecb: usd && ils ? { publishedOn: usd.publishedOn, usd: usd.rate, ils: ils.rate, ...(gbp ? { gbp: gbp.rate } : {}), blend } : null, boi: boi ? { publishedOn: boi.publishedOn, rate: boi.rate } : null }, from, home, date);
      },
    };
  }

  /** Every record that ever posted, or is inside the opening entry. */
  sources(organizationId: string): SourceRef[] {
    const posted = this.#of(organizationId).filter((e) => e.kind === 'SOURCE');
    return [...posted, ...[...this.#openingOf(organizationId).values()].map((r) => r.entry)].map((e) => ({ type: e.sourceType as SourceRef['type'], id: e.sourceId! }));
  }

  #reversalOf(organizationId: string, id: string): string | null {
    return this.#of(organizationId).find((e) => e.reversalOfId === id)?.id ?? null;
  }

  usedAccountIds(organizationId: string): string[] {
    return this.#of(organizationId).flatMap((e) => e.lines.map((l) => l.accountId));
  }

  list(organizationId: string, filter: EntryFilter, page: EntryPaging): EntryPage {
    const order = page.oldestFirst ? (a: EntryCursor, b: EntryCursor) => newestFirst(b, a) : newestFirst;
    const rows = this.#of(organizationId)
      .filter((e) => (!filter.from || e.entryDate >= filter.from) && (!filter.to || e.entryDate <= filter.to) && (!filter.kind || e.kind === filter.kind) && (!filter.sourceType || e.sourceType === filter.sourceType) && (!filter.accountId || e.lines.some((l) => l.accountId === filter.accountId)))
      .sort(order)
      .filter((e) => !page.cursor || order(page.cursor, e) < 0);
    const items = rows.slice(0, page.limit).map((e) => this.#view(organizationId, e));
    const last = items.at(-1);
    return { items, nextCursor: rows.length > page.limit && last ? { entryDate: last.entryDate, number: last.number } : null };
  }

  get(organizationId: string, id: string): GlEntryView | null {
    const entry = this.#of(organizationId).find((e) => e.id === id);
    return entry ? this.#view(organizationId, entry) : null;
  }

  reportLines(organizationId: string, { to, dimension }: ReportFilter): ReportLine[] {
    return this.#of(organizationId)
      .filter((e) => e.entryDate <= to)
      .flatMap((e) =>
        e.lines
          .filter((l) => !dimension || l[dimension.key] === dimension.value)
          .map((l) => ({
            entryId: e.id, entryDate: e.entryDate, number: e.number, lineNo: l.lineNo, accountId: l.accountId, debitMinor: l.debitMinor, creditMinor: l.creditMinor,
            kind: e.kind, memo: l.memo ?? e.memo, source: e.sourceType && e.sourceId ? { type: e.sourceType, id: e.sourceId } : null,
          })),
      );
  }

  #view(organizationId: string, entry: GlEntry): GlEntryView {
    return { ...entry, lines: entry.lines.map((l) => ({ ...l })), reversedById: this.#reversalOf(organizationId, entry.id), attachmentIds: [...(this.#attachments.get(entry.id) ?? [])] };
  }

  drop(organizationId: string): void {
    this.#entries.delete(organizationId);
    this.#events.delete(organizationId);
    this.#opening.delete(organizationId);
    this.#years.delete(organizationId);
  }
}

/** The last day on or before `date`, else the first after it. */
function nearest(days: readonly string[], date: string): string | undefined {
  const sorted = [...days].sort();
  return sorted.filter((d) => d <= date).at(-1) ?? sorted.find((d) => d > date);
}
