import type { ChartChange, ChartSnapshot, GeneralLedgerRepository, GlAccount, GlBooks, GlMapping } from '../general-ledger/records.js';
import { KeyedQueue } from './keyed-queue.js';

/** MUT-1280: the chart in memory, one definition with the Postgres one (the contract tests). */
export class MemoryGeneralLedger implements GeneralLedgerRepository {
  readonly #books = new Map<string, GlBooks>();
  readonly #accounts = new Map<string, Map<string, GlAccount>>();
  readonly #mappings = new Map<string, Map<string, GlMapping>>();
  readonly #used = new Map<string, Set<string>>();
  readonly #queue = new KeyedQueue();

  readonly #defaultCurrencyOf: (organizationId: string) => string | null;

  constructor(defaultCurrencyOf: (organizationId: string) => string | null) {
    this.#defaultCurrencyOf = defaultCurrencyOf;
  }

  hasBooks(organizationId: string): boolean {
    return this.#books.has(organizationId);
  }

  /** Tests stand in for MUT-1281's journal lines. */
  markUsed(organizationId: string, accountId: string): void {
    this.#used.set(organizationId, (this.#used.get(organizationId) ?? new Set()).add(accountId));
  }

  #snapshot(organizationId: string): ChartSnapshot {
    const books = this.#books.get(organizationId);
    return {
      defaultCurrency: this.#defaultCurrencyOf(organizationId),
      books: books ? { ...books } : null,
      accounts: [...(this.#accounts.get(organizationId)?.values() ?? [])].map((a) => ({ ...a })).sort((a, b) => a.code.localeCompare(b.code)),
      mappings: [...(this.#mappings.get(organizationId)?.values() ?? [])].map((m) => ({ ...m })),
      usedAccountIds: new Set(this.#used.get(organizationId)),
    };
  }

  read: GeneralLedgerRepository['read'] = async (organizationId) => this.#snapshot(organizationId);

  change: GeneralLedgerRepository['change'] = (organizationId, decide) =>
    this.#queue.run(organizationId, async () => {
      const { change, result } = decide(this.#snapshot(organizationId));
      this.#apply(organizationId, change);
      return result;
    });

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
    }
  }
}
