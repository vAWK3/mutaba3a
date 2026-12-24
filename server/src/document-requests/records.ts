import type { AttachmentRecord, BusinessPaperRecord } from '../repositories/ports.js';

/**
 * MUT-2398 (epic MUT-1840, ADR-774): what MTB3A keeps of a request for documents an accountant's office made through
 * Makhzan. The rows are the client's (`organizationId`), so they go when the client does; `askingOrganizationId` is the
 * office, and nobody else reads them. Never here: the link, the code, or the recipient's name and email.
 */
export type RequestStatus = 'SENDING' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'DECLINED' | 'CANCELLED';
/** Still waiting for the client. */
export const isOpen = (status: RequestStatus): boolean => status === 'PENDING' || status === 'IN_PROGRESS';

export type RequestItemStatus = 'PENDING' | 'SUBMITTED' | 'REJECTED' | 'SIGNED';
export interface RequestItem {
  id: string;
  kind: 'UPLOAD' | 'SIGN';
  documentType: string;
  /** The office's own name for it, as it was sent; null for a built-in type. */
  name: string | null;
  /** The saved type it was asked as. */
  typeId: string | null;
  status: RequestItemStatus;
  /** How many times it was sent; a new number is a new file. */
  submission: number;
  rejectReason: string | null;
  problem: string | null;
  receivedAt: string | null;
}
/** Makhzan has this document and it can be fetched. */
export const isHeld = (item: Pick<RequestItem, 'status'>): boolean => item.status === 'SUBMITTED' || item.status === 'SIGNED';

/** What the last reading said, beside the columns that are searched. */
export interface RequestSnapshot {
  items: RequestItem[];
  sentAt: string | null;
  remindedAt: string | null;
  linkExpiresAt: string | null;
  /** A daily cap on Makhzan's emails is full; the email goes by itself later. */
  mailWaiting: boolean;
  declineReason: string | null;
  declineNote: string | null;
}
export const EMPTY_SNAPSHOT: RequestSnapshot = { items: [], sentAt: null, remindedAt: null, linkExpiresAt: null, mailWaiting: false, declineReason: null, declineNote: null };

export interface DocumentRequestRecord {
  /** Ours; Makhzan gets it as `ref.entityId` and as the create's Idempotency-Key. */
  id: string;
  organizationId: string;
  askingOrganizationId: string;
  /** Makhzan's id; null while the create has not been answered. */
  makhzanId: string | null;
  status: RequestStatus;
  /** Makhzan's version of what is kept here; an older reading never replaces a newer one. */
  version: number;
  byEmail: boolean;
  dueOn: string | null;
  mailFailed: boolean;
  snapshot: RequestSnapshot;
  createdByUserId: string | null;
  createdAt: Date;
  /** When Makhzan was last read. */
  readAt: Date | null;
}

/** One reading of a request. */
export interface RequestReading {
  makhzanId: string;
  status: Exclude<RequestStatus, 'SENDING'>;
  version: number;
  dueOn: string | null;
  mailFailed: boolean;
  snapshot: RequestSnapshot;
}

/** WANTED: to fetch. STORED: ours, an attachment under the row's own id. GONE: Makhzan no longer has it. FAILED: given up. */
export type RequestFileState = 'WANTED' | 'STORED' | 'GONE' | 'FAILED';
/** One row per document and sending (unique), so an event that comes twice or late never makes a second file. */
export interface RequestFileRecord {
  /** Also the id of its attachment and the end of its storage key. */
  id: string;
  organizationId: string;
  requestId: string;
  itemId: string;
  submission: number;
  state: RequestFileState;
  tries: number;
  nextTryAt: Date;
  createdAt: Date;
  /** The business paper made from it, once it was added. */
  paperId: string | null;
}

/** A webhook we took, kept so each id is worked once; ids and codes only. */
export interface MakhzanEventRecord {
  id: string;
  type: string;
  askingOrganizationId: string;
  makhzanRequestId: string | null;
  version: number | null;
  receivedAt: Date;
  /** Set only once the work it asks for succeeded, or was given up. */
  doneAt: Date | null;
  tries: number;
  nextTryAt: Date;
}

export interface RequestCounts {
  organizationId: string;
  open: number;
  overdue: number;
  completed: number;
  declined: number;
  /** Open requests whose last email did not arrive. */
  notDelivered: number;
}

export interface DocumentRequestRepository {
  /** The row before Makhzan is called, SENDING. The same id again answers the row that is there; null when that one is another client's or office's. */
  start(input: Pick<DocumentRequestRecord, 'id' | 'organizationId' | 'askingOrganizationId' | 'byEmail' | 'dueOn' | 'createdByUserId' | 'createdAt'>): Promise<DocumentRequestRecord | null>;
  /** Makhzan refused the create: the SENDING row goes. */
  abandon(organizationId: string, id: string): Promise<void>;
  get(organizationId: string, askingOrganizationId: string, id: string): Promise<DocumentRequestRecord | null>;
  /** The office's requests to one client, newest first, without those still SENDING. */
  listFor(organizationId: string, askingOrganizationId: string, limit: number): Promise<DocumentRequestRecord[]>;
  /** Per client, over the office's requests. `today` is the office's day. */
  counts(askingOrganizationId: string, organizationIds: readonly string[], today: string): Promise<RequestCounts[]>;
  /** By the office and Makhzan's id: what a webhook names. */
  findByMakhzanId(askingOrganizationId: string, makhzanId: string): Promise<DocumentRequestRecord | null>;
  /**
   * Keeps a reading, unless a newer version is already kept or the row is another request's (null). In the same step a row
   * is made for every held document with no file yet, and one still WANTED that is no longer held is GONE.
   */
  applyReading(input: { id: string; askingOrganizationId: string; reading: RequestReading; at: Date }): Promise<DocumentRequestRecord | null>;
  filesOf(organizationId: string, requestId: string): Promise<Array<{ file: RequestFileRecord; attachment: AttachmentRecord | null }>>;

  /** Takes one due file for `leaseMs`; `tries` in the answer is this take's number. */
  claimFile(at: Date, leaseMs: number): Promise<{ file: RequestFileRecord; request: DocumentRequestRecord } | null>;
  /** WANTED → STORED with its attachment (READY, unscanned), in one step. False: not this take's any more, and nothing was written. */
  storeFile(input: { id: string; tries: number; filename: string; mimeType: string; sizeBytes: number; storageKey: string; generation: string | null; at: Date }): Promise<boolean>;
  /** Tried and not done: again at `nextTryAt`, or given up. */
  settleFile(input: { id: string; tries: number; result: { retryAt: Date } | { state: 'GONE' | 'FAILED' } }): Promise<void>;

  /**
   * A copy of a stored file becomes the client's current paper of that kind, only while the current one is
   * `expectedPaperId` (null = none): the copy's own file row (READY, unscanned), the paper and the mark on the request's
   * file are written together, or `changed` and nothing is. The paper before is kept as history.
   */
  addToPapers(input: {
    paperId: string;
    organizationId: string;
    kind: string;
    expectedPaperId: string | null;
    requestFileId: string;
    file: { id: string; filename: string; mimeType: string; sizeBytes: number; storageKey: string; generation: string | null };
    userId: string | null;
    requestId: string | null;
    at: Date;
  }): Promise<{ kind: 'added'; paper: BusinessPaperRecord; replaced: boolean } | { kind: 'changed' }>;

  /** False when the event was taken before. */
  takeEvent(event: Pick<MakhzanEventRecord, 'id' | 'type' | 'askingOrganizationId' | 'makhzanRequestId' | 'version'>, at: Date): Promise<boolean>;
  claimEvent(at: Date, leaseMs: number): Promise<MakhzanEventRecord | null>;
  settleEvent(input: { id: string; tries: number; result: { doneAt: Date } | { retryAt: Date } }): Promise<void>;

  /** Done events received before it. */
  pruneEvents(before: Date): Promise<number>;
  /** SENDING rows older than `before`: a create nobody came back for. */
  dropUnsent(before: Date): Promise<number>;
  /** Requests whose office no longer exists: their rows and files go. Answers the files' storage keys. */
  dropOrphans(at: Date, limit: number): Promise<string[]>;
}
