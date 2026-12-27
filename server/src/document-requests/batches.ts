import type { DocumentRequestRecord, RequestItem } from './records.js';

/**
 * MUT-2689 (epic MUT-1840, ADR-802): an office's saved document lists, and its batches: one ask sent to many clients. The
 * rows hold ids, the office's own words and codes: never a client's name, address, link or code.
 */

/** A document as it is asked, in the words of a request's item: a built-in type; `custom` with a saved type's id; `custom` with a name alone. */
export type AskedDocument = Pick<RequestItem, 'documentType' | 'typeId' | 'name'>;
/** The same document: the same type, or the same name. */
export const asksSame = (a: AskedDocument, b: AskedDocument): boolean =>
  a.documentType !== 'custom' || b.documentType !== 'custom' ? a.documentType === b.documentType : (a.typeId !== null && a.typeId === b.typeId) || (a.name !== null && b.name !== null && a.name.trim().toLowerCase() === b.name.trim().toLowerCase());

export const MAX_LISTS = 30;
export const MAX_BATCH_CLIENTS = 200;

export interface RequestListRecord {
  id: string;
  /** The office. */
  organizationId: string;
  name: string;
  /** A saved type is kept by its id alone: its name is read from Makhzan's list. */
  documents: AskedDocument[];
  createdByUserId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type BatchLanguage = 'ar' | 'he' | 'en';
/** WAITING: not tried yet, or held back. ASKED: the request was made. NOT_SENT: `reason` says why. */
export type BatchClientState = 'WAITING' | 'ASKED' | 'NOT_SENT';
export const NOT_SENT_REASONS = ['ACCESS_ENDED', 'TYPE_NOT_OFFERED', 'NOT_CONFIRMED', 'REFUSED'] as const;
export type NotSentReason = (typeof NOT_SENT_REASONS)[number];
/** Why the rest is held back until a retry. */
export const HELD_REASONS = ['MONTHLY_LIMIT', 'MAKHZAN_UNAVAILABLE', 'REQUESTS_OFF'] as const;
export type HeldReason = (typeof HELD_REASONS)[number];

export interface BatchRecord {
  id: string;
  /** The office. */
  organizationId: string;
  /** The saved list's name when it was sent from one. */
  name: string | null;
  documents: AskedDocument[];
  dueOn: string | null;
  heldReason: HeldReason | null;
  createdByUserId: string | null;
  createdAt: Date;
}

export interface BatchClientRecord {
  batchId: string;
  /** The client. */
  organizationId: string;
  position: number;
  language: BatchLanguage;
  state: BatchClientState;
  reason: NotSentReason | null;
  /** The request's id, known before it is made: from the batch and the client, so nobody is asked twice. */
  requestId: string;
  /** Who asks: whoever sent the batch, or tried this client again. */
  userId: string | null;
}

export interface DocumentRequestBatchRepository {
  listsOf(organizationId: string): Promise<RequestListRecord[]>;
  getList(organizationId: string, id: string): Promise<RequestListRecord | null>;
  /** `taken`: the office has a list of that name (case aside). `full`: it has MAX_LISTS. The same id again is the list there. */
  createList(list: RequestListRecord): Promise<{ kind: 'saved'; list: RequestListRecord } | { kind: 'taken' } | { kind: 'full' }>;
  updateList(organizationId: string, id: string, patch: { name?: string; documents?: AskedDocument[] }, at: Date): Promise<{ kind: 'saved'; list: RequestListRecord } | { kind: 'taken' } | { kind: 'missing' }>;
  deleteList(organizationId: string, id: string): Promise<boolean>;

  /** With its clients, in one step. The same id again changes nothing: the batch that is there, or null when it is another office's. */
  create(batch: BatchRecord, clients: readonly BatchClientRecord[]): Promise<BatchRecord | null>;
  get(organizationId: string, id: string): Promise<BatchRecord | null>;
  clientsOf(organizationId: string, id: string): Promise<BatchClientRecord[]>;
  /** The office's batches that hold one of `clientIds`, newest first, after `before`. */
  list(organizationId: string, clientIds: readonly string[], page: { before: { createdAt: Date; id: string } | null; limit: number }): Promise<BatchRecord[]>;
  /** The next client WAITING, by position; null when none is. */
  nextWaiting(id: string): Promise<BatchClientRecord | null>;
  /** One WAITING client's end; false when it was settled before. */
  settle(id: string, clientId: string, result: { state: 'ASKED' } | { state: 'NOT_SENT'; reason: NotSentReason }): Promise<boolean>;
  hold(id: string, reason: HeldReason): Promise<void>;
  /** Those of `clientIds` not asked yet wait again, asked by `userId`, and nothing holds the batch back. How many. */
  again(organizationId: string, id: string, clientIds: readonly string[], userId: string): Promise<number>;
  /** The office's requests by id, for what became of a batch's clients. */
  requestsOf(organizationId: string, ids: readonly string[]): Promise<DocumentRequestRecord[]>;
  /** The office's open requests to these clients. */
  openRequests(organizationId: string, clientIds: readonly string[]): Promise<DocumentRequestRecord[]>;
}

/** The same list twice is one name: spaces and case aside. */
export const listNameKey = (name: string): string => name.trim().replace(/\s+/g, ' ').toLowerCase();
