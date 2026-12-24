import type { LedgerStore } from '../repositories/ports.js';
import type { DocumentTypeLibrary, LibraryList, LibraryType } from './type-library.js';

/**
 * MUT-2398 (ADR-774): an office's list of document types, read from Makhzan and applied to every client's copy. Each
 * reading takes a number before it starts, and is applied under the office's one lock only while no later one was, so an
 * older reading never lands after a newer one and no database connection waits for Makhzan.
 */
interface OfficeTypesDeps {
  store: Pick<LedgerStore, 'businessPapers' | 'memberships' | 'barmajiyatIdentities'>;
  library: DocumentTypeLibrary;
  now: () => Date;
}

const ATTEMPTS = 3;

/** Someone else kept writing between our reading and its use; worth trying again later. */
export class TypesKeptChanging extends Error {
  constructor() {
    super('document types kept changing');
    this.name = 'TypesKeptChanging';
  }
}

/**
 * Whether a name typed for the first time is saved in the office's list, for next time. Yes from the first use (Basel,
 * 2026-12-24: "saved for future use"). Makhzan's planner suggests waiting while nobody can open the page that renames and
 * removes a type; to do that, return `(await manageUrl()) !== null`. A name that is not saved is asked for once, under
 * that name, and can't be added to business papers.
 */
export async function savesNewTypes(manageUrl: () => Promise<string | null>): Promise<boolean> {
  void manageUrl; // Not asked: the answer is yes either way.
  return true;
}

/** Reads the list and brings every client's copy in line: on the webhook, and whenever the list is offered. */
export async function readOfficeTypes({ store, library, now }: OfficeTypesDeps, officeId: string): Promise<LibraryList> {
  for (let i = 0; i < ATTEMPTS; i++) {
    const ticket = await store.businessPapers.openTypesReading(officeId);
    const list = await library.list(officeId);
    if (await store.businessPapers.applyTypesReading({ askingOrganizationId: officeId, ticket, types: list.types, at: now() })) return list;
  }
  throw new TypesKeptChanging();
}

/**
 * The type of that name (made when there is none) or id, handed to `save` with the number of the reading it came from.
 * `save` answers `stale` when a later reading was applied meanwhile: the type may be gone, so it is looked up again.
 * Null: no type in use has that id.
 */
export async function withOfficeType<R extends { kind: string }>({ store, library }: OfficeTypesDeps, officeId: string, pick: { name: string } | { typeId: string }, save: (type: LibraryType, ticket: number) => Promise<R>): Promise<Exclude<R, { kind: 'stale' }> | null> {
  let typeId = 'typeId' in pick ? pick.typeId : null;
  for (let i = 0; i < ATTEMPTS; i++) {
    const ticket = await store.businessPapers.openTypesReading(officeId);
    const type = typeId === null && 'name' in pick ? await library.add(officeId, pick.name) : (await library.list(officeId)).types.find((t) => t.id === typeId && !t.removed);
    if (!type) return null;
    typeId = type.id;
    const result = await save(type, ticket);
    if (result.kind !== 'stale') return result as Exclude<R, { kind: 'stale' }>;
  }
  throw new TypesKeptChanging();
}

/** Makhzan's page, only for who it lets in: an admin of the office with a linked Barmajiyat account. */
export async function manageUrlFor({ store }: Pick<OfficeTypesDeps, 'store'>, officeId: string, userId: string, manageUrl: string | null): Promise<string | null> {
  if (manageUrl === null) return null;
  const membership = await store.memberships.find(userId, officeId);
  if (membership?.role !== 'OWNER') return null;
  return (await store.barmajiyatIdentities.findByUser(userId)) ? manageUrl : null;
}
