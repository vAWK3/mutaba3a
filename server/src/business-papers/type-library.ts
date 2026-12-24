import { randomUUID } from 'node:crypto';
import { sameTypeName } from './custom-types.js';

/**
 * MUT-2400 (ADR-766): the one door to Makhzan's list of custom document types, one list per business that asks. MUT-2398
 * connects the real one; `MemoryDocumentTypeLibrary` stands in for tests, development and QA. MTB3A adds and reads
 * only: renaming and removing happen on Makhzan's own page.
 */
export interface LibraryType {
  /** Makhzan's id, opaque. */
  id: string;
  name: string;
  removed: boolean;
}

export interface DocumentTypeLibrary {
  /** The business's types, removed ones included, oldest first. */
  list(askingOrganizationId: string): Promise<LibraryType[]>;
  /** The type of that name (trimmed, letter case aside), made when there is none. */
  add(askingOrganizationId: string, name: string): Promise<LibraryType>;
  /** Makhzan's page where the business renames and removes its types; null where there is none yet. */
  manageUrl(askingOrganizationId: string): string | null;
}

/** The stand-in: kept in memory, gone on restart. */
export class MemoryDocumentTypeLibrary implements DocumentTypeLibrary {
  readonly #types = new Map<string, LibraryType[]>();

  constructor(private readonly page: string | null = null) {}

  #of(askingOrganizationId: string): LibraryType[] {
    const types = this.#types.get(askingOrganizationId) ?? [];
    this.#types.set(askingOrganizationId, types);
    return types;
  }

  list: DocumentTypeLibrary['list'] = async (askingOrganizationId) => this.#of(askingOrganizationId).map((t) => ({ ...t }));

  add: DocumentTypeLibrary['add'] = async (askingOrganizationId, name) => {
    const types = this.#of(askingOrganizationId);
    const existing = types.find((t) => !t.removed && sameTypeName(t.name, name));
    if (existing) return { ...existing };
    const type = { id: randomUUID(), name, removed: false };
    types.push(type);
    return { ...type };
  };

  manageUrl: DocumentTypeLibrary['manageUrl'] = () => this.page;

  /** What the business does on Makhzan's page, for tests. */
  edit(askingOrganizationId: string, id: string, change: Partial<Omit<LibraryType, 'id'>>): void {
    const type = this.#of(askingOrganizationId).find((t) => t.id === id);
    if (type) Object.assign(type, change);
  }
}
