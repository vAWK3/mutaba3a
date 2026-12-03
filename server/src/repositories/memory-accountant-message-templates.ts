import type { AccountantMessageBodies, AccountantMessageLocale, AccountantMessageTemplateRecord, AccountantMessageTemplateRepository } from './ports.js';
import { ForeignKeyViolation } from './memory.js';

interface Row {
  id: string;
  accountantUserId: string;
  name: string;
  currentVersion: number;
  copiedFromStarter: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  /** version -> bodies */
  versions: Map<number, AccountantMessageBodies>;
}

/**
 * MUT-980 (epic MUT-977): accountant message templates in memory, one definition with the Postgres one (the shared
 * contract tests). Every method is synchronous between its read and write, standing in for the transaction.
 */
export class MemoryAccountantMessageTemplates implements AccountantMessageTemplateRepository {
  readonly #rows = new Map<string, Row>();
  readonly #offices = new Map<string, string | null>();
  readonly #personExists: (userId: string) => boolean;

  constructor(personExists: (userId: string) => boolean) {
    this.#personExists = personExists;
  }

  #view(row: Row, version: number): AccountantMessageTemplateRecord | null {
    const bodies = row.versions.get(version);
    if (!bodies) return null;
    return {
      id: row.id,
      accountantUserId: row.accountantUserId,
      name: row.name,
      currentVersion: row.currentVersion,
      version,
      bodies: { ...bodies },
      copiedFromStarter: row.copiedFromStarter,
      archivedAt: row.archivedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  list: AccountantMessageTemplateRepository['list'] = async (accountantUserId) =>
    [...this.#rows.values()]
      .filter((r) => r.accountantUserId === accountantUserId && r.archivedAt === null)
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id))
      .map((r) => this.#view(r, r.currentVersion)!);

  get: AccountantMessageTemplateRepository['get'] = async (accountantUserId, id, version) => {
    const row = this.#rows.get(id);
    if (!row || row.accountantUserId !== accountantUserId) return null;
    return this.#view(row, version ?? row.currentVersion);
  };

  create: AccountantMessageTemplateRepository['create'] = async (input) => {
    if (!this.#personExists(input.accountantUserId)) throw new ForeignKeyViolation('accountant_message_templates.accountantUserId');
    const row: Row = {
      id: input.id,
      accountantUserId: input.accountantUserId,
      name: input.name,
      currentVersion: 1,
      copiedFromStarter: input.copiedFromStarter,
      archivedAt: null,
      createdAt: input.at,
      updatedAt: input.at,
      versions: new Map([[1, { ...input.bodies }]]),
    };
    this.#rows.set(row.id, row);
    return this.#view(row, 1)!;
  };

  update: AccountantMessageTemplateRepository['update'] = async ({ accountantUserId, id, expectedVersion, name, bodies, at }) => {
    const row = this.#rows.get(id);
    if (!row || row.accountantUserId !== accountantUserId || row.archivedAt !== null) return { kind: 'not_found' };
    if (row.currentVersion !== expectedVersion) return { kind: 'version_mismatch', currentVersion: row.currentVersion };
    const next = row.currentVersion + 1;
    const locales = Object.keys(bodies ?? row.versions.get(row.currentVersion)!) as AccountantMessageLocale[];
    const source = bodies ?? row.versions.get(row.currentVersion)!;
    row.versions.set(next, Object.fromEntries(locales.map((l) => [l, source[l]!])) as AccountantMessageBodies);
    row.currentVersion = next;
    if (name !== undefined) row.name = name;
    row.updatedAt = at;
    return { kind: 'updated', template: this.#view(row, next)! };
  };

  archive: AccountantMessageTemplateRepository['archive'] = async ({ accountantUserId, id, at }) => {
    const row = this.#rows.get(id);
    if (!row || row.accountantUserId !== accountantUserId) return false;
    if (row.archivedAt === null) {
      row.archivedAt = at;
      row.updatedAt = at;
    }
    return true;
  };

  getOfficeName: AccountantMessageTemplateRepository['getOfficeName'] = async (accountantUserId) => this.#offices.get(accountantUserId) ?? null;

  setOfficeName: AccountantMessageTemplateRepository['setOfficeName'] = async ({ accountantUserId, officeName }) => {
    if (!this.#personExists(accountantUserId)) throw new ForeignKeyViolation('accountant_message_settings.accountantUserId');
    this.#offices.set(accountantUserId, officeName);
  };

  /** The account purge: the person's templates (with their versions) and office name go. */
  forget(userId: string): void {
    for (const [id, row] of this.#rows) if (row.accountantUserId === userId) this.#rows.delete(id);
    this.#offices.delete(userId);
  }
}
