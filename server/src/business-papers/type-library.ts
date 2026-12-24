import { randomUUID } from 'node:crypto';
import { MakhzanRefused, type MakhzanClient } from '../makhzan/client.js';
import { sameTypeName } from './custom-types.js';

/**
 * MUT-2400 (ADR-766): the one door to Makhzan's list of custom document types, one list per business that asks. `makhzanDocumentTypes`
 * is the real one; `MemoryDocumentTypeLibrary` stands in for tests, development and QA. MTB3A adds and reads
 * only: renaming and removing happen on Makhzan's own page.
 */
export interface LibraryType {
  /** Makhzan's id, opaque. */
  id: string;
  name: string;
  removed: boolean;
}

/** Makhzan won't take the name: not one it can keep, the list is full (`max`), or the business may not add. Anything else that goes wrong is "unavailable". */
export class DocumentTypeRefused extends Error {
  constructor(
    readonly reason: 'NAME' | 'LIST_FULL' | 'NOT_ALLOWED',
    readonly max: number | null = null,
  ) {
    super(`document type refused: ${reason}`);
    this.name = 'DocumentTypeRefused';
  }
}

export interface LibraryList {
  /** The business's types, removed ones included, oldest first. One we hold that is not here was removed. */
  types: LibraryType[];
  /** Makhzan's page where the business renames and removes its types; null while nobody from it can open the page. */
  manageUrl: string | null;
}

export interface DocumentTypeLibrary {
  list(askingOrganizationId: string): Promise<LibraryList>;
  /** The type of that name (trimmed, letter case aside), made when there is none. */
  add(askingOrganizationId: string, name: string): Promise<LibraryType>;
}

/** MUT-2398: the real list, over Makhzan's API (MAKH-55). */
export function makhzanDocumentTypes(client: Pick<MakhzanClient, 'documentTypes' | 'addDocumentType'>): DocumentTypeLibrary {
  return {
    list: (askingOrganizationId) => client.documentTypes(askingOrganizationId),
    async add(askingOrganizationId, name) {
      try {
        return await client.addDocumentType(askingOrganizationId, name);
      } catch (err) {
        if (!(err instanceof MakhzanRefused)) throw err;
        if (err.status === 400) throw new DocumentTypeRefused('NAME');
        if (err.code === 'TOO_MANY_TYPES') throw new DocumentTypeRefused('LIST_FULL', err.details.max ?? null);
        if (err.code === 'NOT_ENTITLED') throw new DocumentTypeRefused('NOT_ALLOWED');
        throw err;
      }
    },
  };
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

  list: DocumentTypeLibrary['list'] = async (askingOrganizationId) => ({ types: this.#of(askingOrganizationId).map((t) => ({ ...t })), manageUrl: this.page });

  add: DocumentTypeLibrary['add'] = async (askingOrganizationId, name) => {
    const types = this.#of(askingOrganizationId);
    const existing = types.find((t) => !t.removed && sameTypeName(t.name, name));
    if (existing) return { ...existing };
    const type = { id: randomUUID(), name, removed: false };
    types.push(type);
    return { ...type };
  };

  /** A removed name erased for good, for tests. */
  forget(askingOrganizationId: string, id: string): void {
    this.#types.set(askingOrganizationId, this.#of(askingOrganizationId).filter((t) => t.id !== id));
  }

  /** What the business does on Makhzan's page, for tests. */
  edit(askingOrganizationId: string, id: string, change: Partial<Omit<LibraryType, 'id'>>): void {
    const type = this.#of(askingOrganizationId).find((t) => t.id === id);
    if (type) Object.assign(type, change);
  }
}
