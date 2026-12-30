import type { LedgerStore } from '../repositories/ports.js';
import { isOpen, isTooLate, type DocumentRequestRecord, type RequestItem } from './records.js';

/**
 * MUT-2687 (epic MUT-1840): the client's side of a document request: what a business's own people may know of it. Only
 * requests of an office that still holds an ACTIVE grant on the profile; when the access ends, they are gone from here.
 * Reads beneath the guard, so whoever calls has checked that the person owns the profile.
 */

/** Closed ones stay readable this long. */
export const CLOSED_FOR_DAYS = 30;
export const CLIENT_LIST_LIMIT = 100;

/**
 * MUT-1851: the offices whose clients answer in MTB3A (CLIENT_ANSWERS, CLIENT_ANSWERS_OFFICES), by organization id.
 * Everyone only when it says 'all'; an empty list is nobody. Any other office's request is as with the switch off.
 */
export type AnsweredOffices = 'all' | readonly string[];
export const isAnswered = (offices: AnsweredOffices, officeId: string): boolean => offices === 'all' || offices.includes(officeId);

export interface ClientDocumentRequest {
  row: DocumentRequestRecord;
  officeName: string;
}
type Store = Pick<LedgerStore, 'documentRequests' | 'accountantGrants' | 'organizations'>;

/** The offices that may still ask this client, of those answered in MTB3A. */
async function askingOffices(store: Store, organizationId: string, offices: AnsweredOffices): Promise<string[]> {
  const grants = await store.accountantGrants.listByOrganization(organizationId);
  return [...new Set(grants.flatMap((g) => (g.status === 'ACTIVE' && g.officeOrganizationId && isAnswered(offices, g.officeOrganizationId) ? [g.officeOrganizationId] : [])))];
}

/** Whether such an office works on any of these profiles: only then has a phone anything to ask for (MUT-1851). */
export type AskedReader = (organizationIds: readonly string[]) => Promise<boolean>;
export const askedReader = (store: Store, answered: AnsweredOffices): AskedReader => async (organizationIds) => (await Promise.all(organizationIds.map((id) => askingOffices(store, id, answered)))).some((offices) => offices.length > 0);

/** Open ones, and those closed in the last CLOSED_FOR_DAYS; newest first. */
export async function requestsOfClient(store: Store, organizationId: string, now: Date, answered: AnsweredOffices): Promise<ClientDocumentRequest[]> {
  const offices = await askingOffices(store, organizationId, answered);
  if (offices.length === 0) return [];
  const rows = await store.documentRequests.listForClient(organizationId, offices, new Date(now.getTime() - CLOSED_FOR_DAYS * 86_400_000), CLIENT_LIST_LIMIT);
  const names = new Map((await store.organizations.getByIds([...new Set(rows.map((r) => r.askingOrganizationId))])).map((o) => [o.id, o.name]));
  // An office that no longer exists asks nobody: the sweep takes its rows.
  return rows.flatMap((row) => (names.has(row.askingOrganizationId) ? [{ row, officeName: names.get(row.askingOrganizationId)! }] : []));
}

/** One of them; null when there is no such request here, or its office may no longer ask. */
export async function requestOfClient(store: Store, organizationId: string, id: string, answered: AnsweredOffices): Promise<ClientDocumentRequest | null> {
  const row = await store.documentRequests.getForClient(organizationId, id);
  if (!row || !(await askingOffices(store, organizationId, answered)).includes(row.askingOrganizationId)) return null;
  const office = await store.organizations.getById(row.askingOrganizationId);
  return office ? { row, officeName: office.name } : null;
}

/** Still the client's to do: not sent, or needed again; not being checked (MUT-1851), not signed, and not too late to sign (MUT-2688). */
export const isClientsToDo = (item: Pick<RequestItem, 'kind' | 'status' | 'problem' | 'checking'>): boolean => (item.status === 'PENDING' || item.status === 'REJECTED') && !item.checking && !isTooLate(item);
/** A document to sign that is not signed yet: the request is answered on Makhzan's page. */
export const toSign = (row: Pick<DocumentRequestRecord, 'snapshot'>): RequestItem | null => row.snapshot.items.find((i) => i.kind === 'SIGN' && isClientsToDo(i)) ?? null;
/** When the client was last told of it. */
export const lastNewsAt = (row: DocumentRequestRecord): Date => (row.snapshot.told ? new Date(row.snapshot.told.at) : row.createdAt);

/**
 * The open requests, for Home, Waiting for you and the bell, which run on the guarded store: they get this and nothing
 * else of the requests. One whose every document is sent and being checked waits for nobody (MUT-1851). Null while CLIENT_ANSWERS is off or Makhzan is not connected.
 */
export type OpenRequestsReader = (organizationId: string, now: Date) => Promise<ClientDocumentRequest[]>;
export const openRequestsReader = (store: Store, answered: AnsweredOffices): OpenRequestsReader => async (organizationId, now) => (await requestsOfClient(store, organizationId, now, answered)).filter(({ row }) => isOpen(row.status) && row.snapshot.items.some(isClientsToDo) && !row.snapshot.items.some(isTooLate));
