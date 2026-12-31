import { createHash } from 'node:crypto';
import { normalizeEmail } from '../auth/users.js';
import { DELETED_PROBLEM } from '../makhzan/contract.js';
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
  /** MUT-1851: sent by the client and still being scanned. Absent when not. */
  checking?: true;
}
/** Makhzan has this document and it can be fetched. */
export const isHeld = (item: Pick<RequestItem, 'status'>): boolean => item.status === 'SUBMITTED' || item.status === 'SIGNED';

/** MUT-2688: nobody signed it in time and Makhzan deleted the PDF: it can't be signed or reminded of any more, only cancelled. */
export const isTooLate = (item: Pick<RequestItem, 'kind' | 'status' | 'problem'>): boolean => item.kind === 'SIGN' && item.status !== 'SIGNED' && item.problem === DELETED_PROBLEM;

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
  /** MUT-2687: who signs, by name; only on a request with a document to sign, null on every other. Never the email. */
  signerName: string | null;
  /** MUT-1851: `signerMarkOf` the signer's address, to know them when they are signed in. Never leaves the server. */
  signerMark: string | null;
  /** MUT-2687: what the client was last told of, and when. Ours: a reading carries null and never clears it. */
  told: { what: ClientNews; at: string } | null;
  /** MUT-2687: the last reminder in MTB3A, beside or instead of Makhzan's email. Ours, as `told`. */
  appRemindedAt: string | null;
  /** MUT-2696: what the person who asked was told, once in the request's life, and when. Ours, as `told`. */
  officeTold: { what: OfficeNews; at: string } | null;
}
export const EMPTY_SNAPSHOT: RequestSnapshot = { items: [], sentAt: null, remindedAt: null, linkExpiresAt: null, mailWaiting: false, declineReason: null, declineNote: null, signerName: null, signerMark: null, told: null, appRemindedAt: null, officeTold: null };

/** One-way, and different for each request: it says whether a given address is the signer's, and never which one is. */
export const signerMarkOf = (makhzanId: string, email: string): string => createHash('sha256').update(`${makhzanId}\n${normalizeEmail(email)}`).digest('hex');
export const isSigner = (row: Pick<DocumentRequestRecord, 'makhzanId' | 'snapshot'>, email: string): boolean => row.makhzanId !== null && row.snapshot.signerMark === signerMarkOf(row.makhzanId, email);

/** MUT-2687: what a client hears about in MTB3A. */
export type ClientNews = 'ASKED' | 'SENT_BACK' | 'REMINDED';
/** MUT-2696: what the person who asked hears: everything arrived, or it was declined. */
export type OfficeNews = 'ARRIVED' | 'DECLINED';
/** One reminder in this long, however it goes. */
export const REMIND_EVERY_MS = 24 * 60 * 60_000;
export const mayRemindInApp = (snapshot: Pick<RequestSnapshot, 'appRemindedAt'>, at: Date): boolean => snapshot.appRemindedAt === null || at.getTime() - Date.parse(snapshot.appRemindedAt) >= REMIND_EVERY_MS;

/**
 * MUT-2687: what is new for the client in a reading, against what was kept. The stores call it under the row's lock, so one
 * change is news once however many readings bring it. A document that opened again by itself (`problem`) is not: the list says it.
 */
function newsIn(was: DocumentRequestRecord, reading: RequestReading, at: Date): ClientNews | null {
  if (!isOpen(reading.status)) return null;
  if (was.makhzanId === null) return 'ASKED';
  const before = new Map(was.snapshot.items.map((i) => [i.id, i]));
  const sentBack = reading.snapshot.items.some((i) => {
    const old = before.get(i.id);
    return i.status === 'REJECTED' && i.problem === null && !(old?.status === 'REJECTED' && old.submission === i.submission);
  });
  if (sentBack) return 'SENT_BACK';
  const { remindedAt } = reading.snapshot;
  return remindedAt !== null && remindedAt !== was.snapshot.remindedAt && mayRemindInApp(was.snapshot, at) ? 'REMINDED' : null;
}

/** MUT-2696: the first end of a request, and only the first: sent back and completed again is not news. Under the same lock. */
function officeNewsIn(was: DocumentRequestRecord, reading: RequestReading): OfficeNews | null {
  if (was.snapshot.officeTold !== null || reading.status === was.status) return null;
  if (reading.status === 'COMPLETED') return 'ARRIVED';
  return reading.status === 'DECLINED' ? 'DECLINED' : null;
}

/** The marks of a reminder in MTB3A. */
export const remindedInApp = (at: Date): Pick<RequestSnapshot, 'told' | 'appRemindedAt'> => ({ told: { what: 'REMINDED', at: at.toISOString() }, appRemindedAt: at.toISOString() });

/** The snapshot to keep: the reading's, with what is ours carried over. */
export function snapshotAfter(was: DocumentRequestRecord, reading: RequestReading, at: Date): { snapshot: RequestSnapshot; news: ClientNews | null; officeNews: OfficeNews | null } {
  const news = newsIn(was, reading, at);
  const officeNews = officeNewsIn(was, reading);
  return {
    news,
    officeNews,
    snapshot: {
      ...reading.snapshot,
      told: news ? { what: news, at: at.toISOString() } : was.snapshot.told,
      appRemindedAt: news === 'REMINDED' ? at.toISOString() : was.snapshot.appRemindedAt,
      officeTold: officeNews ? { what: officeNews, at: at.toISOString() } : was.snapshot.officeTold,
    },
  };
}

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
  /** MUT-2694: when anyone of the office first opened it declined, or the office asked this client again; null before. */
  declineSeenAt: Date | null;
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

/** A reading that was kept: the row now, its status before, and what in it is news to the client. */
export interface KeptReading {
  request: DocumentRequestRecord;
  was: RequestStatus;
  news: ClientNews | null;
  /** MUT-2696: news to the person who asked. */
  officeNews: OfficeNews | null;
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
  /** MUT-2694: when anyone of the office first opened it; a later opening leaves it. */
  firstOpenedAt: Date | null;
}

/** MUT-2694: a client and the office its grant goes through: whose requests may be read there. */
export interface OfficeClient {
  organizationId: string;
  askingOrganizationId: string;
}
/** MUT-2694: a request that waits for the office. */
export interface RequestForOffice {
  request: DocumentRequestRecord;
  /** Documents nobody of the office opened, added to business papers or sent back; one that will not open (infected) is not among them. */
  toReview: number;
  /** When the first of them was heard of. */
  toReviewSince: Date | null;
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
  /**
   * MUT-2687: the client's side, across the offices that may still ask it: the open ones, and those last read as closed
   * since `since`, newest first, without those still SENDING.
   */
  listForClient(organizationId: string, askingOrganizationIds: readonly string[], since: Date, limit: number): Promise<DocumentRequestRecord[]>;
  /** MUT-2687: one of the client's, whichever office asked: the caller checks that the office still may. Never one still SENDING. */
  getForClient(organizationId: string, id: string): Promise<DocumentRequestRecord | null>;
  /** Per client, over the office's requests. `today` is the office's day. */
  counts(askingOrganizationId: string, organizationIds: readonly string[], today: string): Promise<RequestCounts[]>;
  /** By the office and Makhzan's id: what a webhook names. */
  findByMakhzanId(askingOrganizationId: string, makhzanId: string): Promise<DocumentRequestRecord | null>;
  /**
   * Keeps a reading, unless a newer version is already kept or the row is another request's (null). In the same step a row
   * is made for every held document with no file yet, and one still WANTED that is no longer held is GONE. MUT-2694: the first
   * reading of a new request is the office asking again, so what this client declined before counts as seen.
   */
  applyReading(input: { id: string; askingOrganizationId: string; reading: RequestReading; at: Date }): Promise<KeptReading | null>;
  /** MUT-2687: a reminder in MTB3A, once in REMIND_EVERY_MS: the row with it marked, or null when it is closed or was reminded since. */
  remindInApp(input: { organizationId: string; askingOrganizationId: string; id: string; at: Date }): Promise<DocumentRequestRecord | null>;
  /**
   * MUT-2694: the requests of these offices to these clients that wait for the office, oldest first: a document to review,
   * declined and not seen, or open with an email that did not arrive.
   */
  waitingForOffice(clients: readonly OfficeClient[], limit: number): Promise<RequestForOffice[]>;
  /** MUT-2694: once: a file already opened keeps its first time. */
  markFileOpened(input: { organizationId: string; fileId: string; at: Date }): Promise<void>;
  /** MUT-2694: once, and only while it is declined. */
  markDeclineSeen(input: { organizationId: string; askingOrganizationId: string; id: string; at: Date }): Promise<void>;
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
