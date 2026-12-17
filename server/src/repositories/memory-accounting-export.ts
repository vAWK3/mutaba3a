import type { MovementTypes } from '../accounting-export/card-map.js';
import { EMPTY_MOVEMENT_TYPES, type AccountingExportRepository, type CardMapRecord, type CardMapWrite } from '../accounting-export/records.js';

interface Row {
  templateOverride: CardMapRecord['templateOverride'];
  movementTypes: MovementTypes;
  version: number;
  cards: Map<string, string>;
}

/** MUT-1164: the card maps in memory, one definition with the Postgres one (the contract tests). */
export class MemoryAccountingExport implements AccountingExportRepository {
  readonly #rows = new Map<string, Row>();

  #read(organizationId: string): CardMapRecord {
    const r = this.#rows.get(organizationId);
    return r ? { templateOverride: r.templateOverride, movementTypes: { ...r.movementTypes }, version: r.version, cards: new Map(r.cards) } : { templateOverride: null, movementTypes: { ...EMPTY_MOVEMENT_TYPES }, version: 0, cards: new Map() };
  }

  getCardMap: AccountingExportRepository['getCardMap'] = async (organizationId) => this.#read(organizationId);

  putCardMap: AccountingExportRepository['putCardMap'] = async (organizationId, write: CardMapWrite) => {
    const current = this.#read(organizationId);
    if ((write.expectedVersion ?? 0) !== current.version) return { ok: false, currentVersion: current.version };
    const next = this.#read(organizationId);
    const changedKeys: string[] = [];
    for (const [key, code] of Object.entries(write.cards)) {
      const had = next.cards.get(key) ?? null;
      if (code === had) continue;
      if (code === null) next.cards.delete(key);
      else next.cards.set(key, code);
      changedKeys.push(key);
    }
    let settingsChanged = false;
    if (write.templateOverride !== undefined && write.templateOverride !== next.templateOverride) {
      next.templateOverride = write.templateOverride;
      settingsChanged = true;
    }
    for (const [kind, code] of Object.entries(write.movementTypes ?? {}) as [keyof MovementTypes, string | null][]) {
      if (code === next.movementTypes[kind]) continue;
      next.movementTypes[kind] = code;
      settingsChanged = true;
    }
    if (changedKeys.length === 0 && !settingsChanged) return { ok: true, record: current, changedKeys, settingsChanged };
    next.version = current.version + 1;
    this.#rows.set(organizationId, { templateOverride: next.templateOverride, movementTypes: next.movementTypes, version: next.version, cards: next.cards });
    return { ok: true, record: this.#read(organizationId), changedKeys: changedKeys.sort(), settingsChanged };
  };

  /** Profiles deleted with their account (the memory store's purge). */
  dropProfiles(organizationIds: Iterable<string>): void {
    for (const id of organizationIds) this.#rows.delete(id);
  }
}
