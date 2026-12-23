import type { LedgerFacts } from '../general-ledger/audit.js';
import type { ChartChange, ChartSnapshot, GeneralLedgerRepository, GlAccount, GlBooks, GlFiscalYear, GlMapping } from '../general-ledger/records.js';
import type { SyncOptions, SyncResult } from '../general-ledger/engine.js';
import type { ManualDimension, ManualJournalTx } from '../general-ledger/manual.js';
import type { ReplayTx } from '../general-ledger/replay/records.js';
import type { PartnerJournalTx, PartnerLedgerEvent } from '../general-ledger/partner-events/records.js';
import type { ReportFilter, ReportLine } from '../general-ledger/reports.js';
import type { EntryCursor, EntryFilter, EntryPage, GlEntryView, SourceRef } from '../general-ledger/journal.js';
import type { FxDailyRateRecord, RepresentativeRateRecord } from './ports.js';
import { KeyedQueue } from './keyed-queue.js';

/** What the books read from the rest of the memory store. */
export interface MemoryLedgerFacts {
  defaultCurrencyOf(organizationId: string): string | null;
  closeOf(organizationId: string): { closedThroughMonth: string | null; timezone: string };
  fxDaily(): Iterable<FxDailyRateRecord>;
  representativeRates(): Iterable<RepresentativeRateRecord>;
  /** MUT-1286: whether a line's id is this profile's, and whether a file may be linked. */
  owns(organizationId: string, dimension: ManualDimension, id: string): boolean;
  linkable(organizationId: string, attachmentId: string): boolean;
  /** MUT-1290: one outbox row for the app that posted the event. */
  announce(event: Parameters<PartnerJournalTx['announce']>[0]): void;
}

/** MUT-1281: the journal (memory-gl-journal.ts), named by its shape only so local mode's chunk never pulls it in. */
export interface MemoryJournalPort {
  sync(organizationId: string, refs: readonly SourceRef[], options: SyncOptions): Promise<SyncResult>;
  list(organizationId: string, filter: EntryFilter, page: { limit: number; cursor: EntryCursor | null }): EntryPage;
  get(organizationId: string, id: string): GlEntryView | null;
  manual<T>(organizationId: string, work: (tx: ManualJournalTx) => Promise<T>): Promise<T>;
  replay<T>(organizationId: string, work: (tx: Omit<ReplayTx, 'activate'>) => Promise<T>): Promise<T>;
  partner<T>(organizationId: string, work: (tx: PartnerJournalTx) => Promise<T>): Promise<T>;
  heldPartnerEvents(organizationId: string): PartnerLedgerEvent[];
  reportLines(organizationId: string, filter: ReportFilter): ReportLine[];
  closedYears(organizationId: string): GlFiscalYear[];
  usedAccountIds(organizationId: string): string[];
  drop(organizationId: string): void;
  audit(organizationId: string): Promise<LedgerFacts | null>;
}

/** MUT-1280: the chart in memory, one definition with the Postgres one (the contract tests). */
export class MemoryGeneralLedger implements GeneralLedgerRepository {
  readonly #books = new Map<string, GlBooks>();
  readonly #accounts = new Map<string, Map<string, GlAccount>>();
  readonly #mappings = new Map<string, Map<string, GlMapping>>();
  readonly #used = new Map<string, Set<string>>();
  readonly #queue = new KeyedQueue();

  /** Null: nothing posts (local mode, GENERAL_LEDGER off, and tests that did not enable it). */
  journal: MemoryJournalPort | null = null;

  constructor(readonly facts: MemoryLedgerFacts) {}

  profilesWithBooks(): string[] {
    return [...this.#books.keys()];
  }

  hasBooks(organizationId: string): boolean {
    return this.#books.has(organizationId);
  }

  /** Tests stand in for journal lines. */
  markUsed(organizationId: string, accountId: string): void {
    this.#used.set(organizationId, (this.#used.get(organizationId) ?? new Set()).add(accountId));
  }

  #snapshot(organizationId: string): ChartSnapshot {
    const books = this.#books.get(organizationId);
    return {
      defaultCurrency: this.facts.defaultCurrencyOf(organizationId),
      books: books ? { ...books } : null,
      accounts: [...(this.#accounts.get(organizationId)?.values() ?? [])].map((a) => ({ ...a })).sort((a, b) => a.code.localeCompare(b.code)),
      mappings: [...(this.#mappings.get(organizationId)?.values() ?? [])].map((m) => ({ ...m })),
      usedAccountIds: new Set([...(this.#used.get(organizationId) ?? []), ...(this.journal?.usedAccountIds(organizationId) ?? [])]),
    };
  }

  read: GeneralLedgerRepository['read'] = async (organizationId) => this.#snapshot(organizationId);

  change: GeneralLedgerRepository['change'] = (organizationId, decide) =>
    this.#queue.run(organizationId, async () => {
      const { change, result } = decide(this.#snapshot(organizationId));
      this.#apply(organizationId, change);
      return result;
    });

  listEntries: GeneralLedgerRepository['listEntries'] = async (organizationId, filter, page) => this.journal?.list(organizationId, filter, page) ?? { items: [], nextCursor: null };

  getEntry: GeneralLedgerRepository['getEntry'] = async (organizationId, id) => this.journal?.get(organizationId, id) ?? null;

  sync: GeneralLedgerRepository['sync'] = (organizationId, refs, options) => {
    const { journal } = this;
    return journal ? this.#queue.run(organizationId, () => journal.sync(organizationId, refs, options)) : Promise.resolve({ posted: [], withoutRate: [] });
  };

  audit: GeneralLedgerRepository['audit'] = async (organizationId) => this.journal?.audit(organizationId) ?? null;

  reportLines: GeneralLedgerRepository['reportLines'] = async (organizationId, filter) => this.journal?.reportLines(organizationId, filter) ?? [];

  manual: GeneralLedgerRepository['manual'] = (organizationId, work) => {
    const { journal } = this;
    if (!journal) return Promise.reject(new Error('general ledger: no journal'));
    return this.#queue.run(organizationId, () => journal.manual(organizationId, work));
  };

  partner: GeneralLedgerRepository['partner'] = (organizationId, work) => {
    const { journal } = this;
    if (!journal) return Promise.reject(new Error('general ledger: no journal'));
    return this.#queue.run(organizationId, () => journal.partner(organizationId, work));
  };

  replay: GeneralLedgerRepository['replay'] = (organizationId, work) => {
    const { journal } = this;
    if (!journal) return Promise.reject(new Error('general ledger: no journal'));
    const activate: ReplayTx['activate'] = async (id, at) => {
      const books = this.#books.get(id);
      if (books?.status !== 'REPLAYING') return false;
      this.#books.set(id, { ...books, status: 'ACTIVE', activatedAt: at });
      return true;
    };
    return this.#queue.run(organizationId, () => journal.replay(organizationId, (tx) => work({ ...tx, activate })));
  };

  heldPartnerEvents: GeneralLedgerRepository['heldPartnerEvents'] = async (organizationId) => this.journal?.heldPartnerEvents(organizationId) ?? [];

  #apply(organizationId: string, change: ChartChange): void {
    if (change.openBooks) this.#books.set(organizationId, { ...change.openBooks });
    const accounts = this.#accounts.get(organizationId) ?? new Map<string, GlAccount>();
    for (const account of change.putAccounts ?? []) accounts.set(account.id, { ...account });
    for (const id of change.deleteAccountIds ?? []) accounts.delete(id);
    this.#accounts.set(organizationId, accounts);
    const mappings = this.#mappings.get(organizationId) ?? new Map<string, GlMapping>();
    for (const mapping of change.putMappings ?? []) mappings.set(`${mapping.kind}:${mapping.key}`, { ...mapping });
    for (const { kind, key } of change.deleteMappings ?? []) mappings.delete(`${kind}:${key}`);
    this.#mappings.set(organizationId, mappings);
  }

  /** Profiles deleted with their account (the memory store's purge). */
  dropProfiles(organizationIds: Iterable<string>): void {
    for (const id of organizationIds) {
      this.#books.delete(id);
      this.#accounts.delete(id);
      this.#mappings.delete(id);
      this.#used.delete(id);
      this.journal?.drop(id);
    }
  }
}
