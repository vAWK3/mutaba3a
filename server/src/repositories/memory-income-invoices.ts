import { directionCountsOf } from '../income-invoices/fields.js';
import { CLIENT_NAME_SCAN_MAX } from '../income-invoices/match.js';
import { readNumberOf } from '../income-invoices/read-number.js';
import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { usageMonthOf } from '../usage/month.js';
import type { MemoryUsage } from './memory-usage.js';
import type {
  ClaimIncomeInvoiceForApprovalInput,
  ClaimIncomeInvoiceForApprovalResult,
  ClaimIncomeInvoiceReadResult,
  CompleteIncomeInvoiceInput,
  CompleteIncomeInvoiceResult,
  CustomerRecord,
  FinishIncomeInvoiceReadOutcome,
  FinishIncomeInvoiceAiReadOutcome,
  FinishIncomeInvoiceReadResult,
  InboxApprovalExpected,
  IncomeInvoiceApprovalClients,
  IncomeInvoiceCleanupBounds,
  IncomeInvoiceCounts,
  IncomeInvoiceDirectionCounts,
  IncomeInvoiceCursor,
  IncomeInvoiceDocType,
  IncomeInvoiceMatchFacts,
  IncomeInvoiceMatchFactsQuery,
  IncomeInvoicePage,
  IncomeInvoiceRecord,
  IncomeInvoiceRepository,
  IncomeInvoiceStatus,
  IncomeInvoiceSuggestion,
  IncomeInvoiceWriteResult,
  JsonObject,
  StartIncomeInvoiceUploadsInput,
} from './ports.js';

const REPOSITORY_METHODS = [
  'startUploads',
  'complete',
  'getById',
  'list',
  'counts',
  'saveEdited',
  'discard',
  'markMoved',
  'claimRead',
  'releaseRead',
  'finishRead',
  'listPendingForSweep',
  'saveSuggestion',
  'listForCleanup',
  'removeForCleanup',
  'claimForApproval',
  'matchFacts',
  // Slice 6: the AI fallback's read.
  'markAiPending',
  'claimAiRead',
  'releaseAiRead',
  'finishAiRead',
  'listAiPendingForSweep',
  // MUT-509: the client approval would use, for a page.
  'approvalClients',
  // MUT-1297: emailed copies' dedupe and the read-time duplicate.
  'existingContentHashes',
  'sameNumber',
  'closeAsDuplicate',
  // MUT-1489: To review counts by direction.
  'directionCounts',
  // MUT-2547: Unassigned.
  'countUnknown',
  'setUnknown',
] as const satisfies ReadonlyArray<keyof IncomeInvoiceRepository>;

/** MUT-507: the usage key of an item's scan, so a retried complete never counts twice. */
export const incomeInvoiceUsageKey = (id: string): string => `income-invoice:${id}`;

/** MUT-507: an item whose file is live (the malware scan's third kind claims these). */
export const INCOME_INVOICE_LIVE_STATUSES: readonly IncomeInvoiceStatus[] = ['TO_REVIEW', 'APPROVED'];
/** MUT-1297: the bytes an emailed attachment is not filed again for (a moved bill's too). */
export const INCOME_INVOICE_HELD_STATUSES: readonly IncomeInvoiceStatus[] = ['TO_REVIEW', 'APPROVED', 'MOVED'];

/** MUT-1297: a new item's fields beyond what the caller gives (an upload's, or an emailed copy's). */
export function freshIncomeInvoiceFields(): Omit<IncomeInvoiceRecord, 'id' | 'organizationId' | 'attachmentId' | 'storageKey' | 'filename' | 'mimeType' | 'sizeBytes' | 'contentSha256' | 'uploadBatchId' | 'source' | 'uploadedByUserId' | 'createdAt'> {
  return {
    status: 'PENDING_UPLOAD',
    scanStatus: 'PENDING',
    objectGeneration: null,
    scanAttempts: 0,
    scanLeaseUntil: null,
    scanQueuedAt: null,
    scannedAt: null,
    scanEngine: null,
    readStatus: 'NONE',
    readAttempts: 0,
    readLeaseUntil: null,
    readRequestedAt: null,
    readFirstClaimedAt: null,
    readFailReason: null,
    readerVersion: null,
    read: null,
    aiReadStatus: 'NONE',
    aiReadAttempts: 0,
    aiReadLeaseUntil: null,
    aiReadRequestedAt: null,
    aiReadFailReason: null,
    docType: null,
    billToYou: false,
    edited: null,
    suggestion: null,
    outcome: null,
    approvedAt: null,
    approvedByUserId: null,
    approvedNumber: null,
    discardedAt: null,
    purgeAfter: null,
    version: 1,
    duplicateOf: null,
    copyEmailId: null,
    readNumber: null,
    discardReason: null,
    unknownAt: null,
  };
}

const copy = (r: IncomeInvoiceRecord): IncomeInvoiceRecord => structuredClone(r);
const newestFirst = (a: IncomeInvoiceRecord, b: IncomeInvoiceRecord) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);
const before = (r: IncomeInvoiceRecord, cursor: IncomeInvoiceCursor) => r.createdAt.getTime() < cursor.createdAt.getTime() || (r.createdAt.getTime() === cursor.createdAt.getTime() && r.id < cursor.id);

/** MUT-507 review: the item is as the approval read it (version, OCR read and AI read status). */
export function matchesExpected(r: Pick<IncomeInvoiceRecord, 'version' | 'readStatus' | 'aiReadStatus'>, expected: InboxApprovalExpected): boolean {
  return r.version === expected.version && r.readStatus === expected.readStatus && r.aiReadStatus === expected.aiReadStatus;
}

/** Whether the cleanup sweep takes the item now: a stale upload, or a discarded or moved item's file past `purgeAfter`. */
export function dueForCleanup(r: Pick<IncomeInvoiceRecord, 'status' | 'createdAt' | 'purgeAfter' | 'storageKey'>, bounds: IncomeInvoiceCleanupBounds): boolean {
  if (r.status === 'PENDING_UPLOAD') return r.createdAt < bounds.pendingUploadBefore;
  return (r.status === 'DISCARDED' || r.status === 'MOVED') && r.storageKey !== '' && r.purgeAfter !== null && r.purgeAfter <= bounds.now;
}

/**
 * MUT-507 (epic MUT-1294, ADR-448): the invoice inbox in memory, one definition with the Postgres one (the shared
 * contract tests). Its map is never in `snapshot()`: the inbox is hosted only (no files signed out), so the local
 * records format does not change. Every method runs with no await between its read and its write, the memory store's
 * stand-in for a transaction.
 */
export class MemoryIncomeInvoices implements IncomeInvoiceRepository {
  private readonly rows = new Map<string, IncomeInvoiceRecord>();

  /** Reads the store's links, documents and customers, which live outside this repository (private: not a method the guard wraps). */
  readonly #matchFactsOf: (organizationId: string, query: IncomeInvoiceMatchFactsQuery) => IncomeInvoiceMatchFacts;
  /** MUT-509: the store's customers (private, as above). */
  readonly #customers: () => Iterable<CustomerRecord>;

  constructor(
    private readonly usage: MemoryUsage,
    matchFactsOf: (organizationId: string, query: IncomeInvoiceMatchFactsQuery) => IncomeInvoiceMatchFacts,
    customers: () => Iterable<CustomerRecord> = () => [],
  ) {
    this.#matchFactsOf = matchFactsOf;
    this.#customers = customers;
    // Own, enumerable methods: the store guard wraps every method it finds on the repository.
    for (const name of REPOSITORY_METHODS) Object.defineProperty(this, name, { value: (this[name] as (...args: never[]) => unknown).bind(this), enumerable: true, writable: true, configurable: true });
  }

  /** The live row, for the memory store's scans (never a copy). */
  row(id: string): IncomeInvoiceRecord | undefined {
    return this.rows.get(id);
  }

  allRows(): IncomeInvoiceRecord[] {
    return [...this.rows.values()];
  }

  /** Account purge: the deleted profiles' items go. */
  dropProfiles(deleted: ReadonlySet<string>): void {
    for (const [id, r] of this.rows) if (deleted.has(r.organizationId)) this.rows.delete(id);
  }

  /** Account purge: on profiles that survive, the person is no longer named (SET NULL). */
  forgetUser(userId: string): void {
    for (const r of this.rows.values()) {
      if (r.uploadedByUserId === userId) r.uploadedByUserId = null;
      if (r.approvedByUserId === userId) r.approvedByUserId = null;
    }
  }

  async startUploads(input: StartIncomeInvoiceUploadsInput): Promise<IncomeInvoiceRecord[]> {
    const made = input.files.map((f): IncomeInvoiceRecord => ({
      ...freshIncomeInvoiceFields(),
      ...f,
      organizationId: input.organizationId,
      uploadBatchId: input.uploadBatchId,
      source: input.source ?? 'UPLOAD',
      uploadedByUserId: input.uploadedByUserId,
      createdAt: input.at,
    }));
    for (const r of made) if (this.rows.has(r.id)) throw new Error(`income invoice ${r.id} exists`);
    for (const r of made) this.rows.set(r.id, r);
    return made.map(copy);
  }

  async complete(input: CompleteIncomeInvoiceInput): Promise<CompleteIncomeInvoiceResult> {
    const r = this.rows.get(input.id);
    if (!r || r.organizationId !== input.organizationId) return { kind: 'not_found' };
    if (r.status !== 'PENDING_UPLOAD') return { kind: 'already', record: copy(r) };
    if (input.usage) {
      // At the cap nothing is written (the memory store has no rollback, so it refuses first).
      const cap = hardCapOf(input.usage.plan, 'SCANS', input.usage.caps, input.usage.limits);
      const used = this.usage.countNow(input.usage.subjectKey, usageMonthOf(input.at), 'SCANS');
      if (cap !== null && used >= cap) return { kind: 'plan_limit', used, cap };
      this.usage.recordNow(usageEvent(input.usage, { kind: 'SCAN', detail: 'INVOICE', entityKey: incomeInvoiceUsageKey(r.id), organizationId: r.organizationId }, input.at), cap);
    }
    Object.assign(r, { status: 'TO_REVIEW', objectGeneration: input.generation, readStatus: 'PENDING', readRequestedAt: input.at });
    const duplicate = [...this.rows.values()]
      .filter((o) => o.id !== r.id && o.organizationId === r.organizationId && o.contentSha256 === r.contentSha256 && INCOME_INVOICE_LIVE_STATUSES.includes(o.status))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))[0];
    // MUT-509: stored on the item, so every later read of it says so.
    r.duplicateOf = duplicate?.id ?? null;
    return { kind: 'ready', record: copy(r), duplicateOf: r.duplicateOf };
  }

  async getById(organizationId: string, id: string): Promise<IncomeInvoiceRecord | null> {
    const r = this.rows.get(id);
    return r && r.organizationId === organizationId ? copy(r) : null;
  }

  async list(organizationId: string, filter: { status?: IncomeInvoiceStatus | readonly IncomeInvoiceStatus[]; unknown?: boolean }, page: { cursor: IncomeInvoiceCursor | null; limit: number }): Promise<IncomeInvoicePage> {
    const statuses: readonly IncomeInvoiceStatus[] = typeof filter.status === 'string' ? [filter.status] : (filter.status ?? ['TO_REVIEW']);
    const rows = [...this.rows.values()].filter((r) => r.organizationId === organizationId && statuses.includes(r.status) && (filter.unknown === undefined || filter.unknown === (r.unknownAt !== null)) && (!page.cursor || before(r, page.cursor))).sort(newestFirst);
    const items = rows.slice(0, page.limit).map(copy);
    const last = items.at(-1);
    return { items, nextCursor: rows.length > page.limit && last ? { createdAt: last.createdAt, id: last.id } : null };
  }

  async counts(organizationId: string): Promise<IncomeInvoiceCounts> {
    const toReview = [...this.rows.values()].filter((r) => r.organizationId === organizationId && r.status === 'TO_REVIEW');
    return { toReview: toReview.length, reading: toReview.filter((r) => r.readStatus === 'PENDING' || r.aiReadStatus === 'PENDING').length };
  }

  async directionCounts(organizationId: string): Promise<IncomeInvoiceDirectionCounts> {
    return directionCountsOf([...this.rows.values()].filter((r) => r.organizationId === organizationId && r.status === 'TO_REVIEW' && r.unknownAt === null));
  }

  async countUnknown(organizationId: string): Promise<number> {
    return [...this.rows.values()].filter((r) => r.organizationId === organizationId && r.status === 'TO_REVIEW' && r.unknownAt !== null).length;
  }

  async setUnknown(organizationId: string, id: string, expectedVersion: number, at: Date | null): Promise<IncomeInvoiceWriteResult> {
    return this.write(organizationId, id, (r) => {
      if (r.version !== expectedVersion) return { kind: 'stale', record: copy(r) };
      Object.assign(r, { unknownAt: at, version: r.version + 1 });
      return { kind: 'updated', record: copy(r) };
    });
  }

  async saveEdited(organizationId: string, id: string, expectedVersion: number, edited: JsonObject): Promise<IncomeInvoiceWriteResult> {
    return this.write(organizationId, id, (r) => {
      if (r.version !== expectedVersion) return { kind: 'stale', record: copy(r) };
      Object.assign(r, { edited: structuredClone(edited), version: r.version + 1 });
      return { kind: 'updated', record: copy(r) };
    });
  }

  async discard(organizationId: string, id: string, at: Date, purgeAfter: Date): Promise<IncomeInvoiceWriteResult> {
    const r = this.rows.get(id);
    if (r && r.organizationId === organizationId && r.status === 'DISCARDED') return { kind: 'updated', record: copy(r) };
    return this.write(organizationId, id, (row) => {
      Object.assign(row, { status: 'DISCARDED', discardedAt: at, purgeAfter, version: row.version + 1 });
      return { kind: 'updated', record: copy(row) };
    });
  }

  async markMoved(organizationId: string, id: string, receiptId: string, _at: Date, purgeAfter: Date): Promise<IncomeInvoiceWriteResult> {
    return this.write(organizationId, id, (r) => {
      Object.assign(r, { status: 'MOVED', outcome: { action: 'moved', receiptId }, purgeAfter, version: r.version + 1 });
      return { kind: 'updated', record: copy(r) };
    });
  }

  async claimRead(id: string, now: Date, leaseMs: number): Promise<ClaimIncomeInvoiceReadResult> {
    const r = this.rows.get(id);
    // MUT-507 review: only a To-review item is read.
    if (!r || r.status !== 'TO_REVIEW' || r.readStatus !== 'PENDING') return { kind: 'none' };
    if (r.readLeaseUntil && r.readLeaseUntil >= now) return { kind: 'busy' };
    Object.assign(r, { readLeaseUntil: new Date(now.getTime() + leaseMs), readAttempts: r.readAttempts + 1, readFirstClaimedAt: r.readFirstClaimedAt ?? now });
    return { kind: 'claimed', record: copy(r) };
  }

  async releaseRead(id: string): Promise<void> {
    const r = this.rows.get(id);
    if (r && r.readStatus === 'PENDING') r.readLeaseUntil = null;
  }

  async finishRead(id: string, outcome: FinishIncomeInvoiceReadOutcome): Promise<FinishIncomeInvoiceReadResult> {
    const r = this.rows.get(id);
    if (!r) return { kind: 'not_found' };
    if (r.readStatus !== 'PENDING') return { kind: 'not_pending' };
    r.readLeaseUntil = null;
    if (r.status !== 'TO_REVIEW') {
      r.readStatus = outcome.status;
      return { kind: 'skipped', record: copy(r) };
    }
    if (outcome.status === 'FAILED') Object.assign(r, { readStatus: 'FAILED', readFailReason: outcome.failReason });
    else Object.assign(r, { readStatus: 'DONE', readFailReason: null, read: structuredClone(outcome.read), docType: outcome.docType, billToYou: outcome.billToYou, readerVersion: outcome.readerVersion, readNumber: readNumberOf(outcome.read) });
    return { kind: 'saved', record: copy(r) };
  }

  async listPendingForSweep(now: Date, limit: number): Promise<IncomeInvoiceRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.readStatus === 'PENDING' && r.status === 'TO_REVIEW' && (!r.readLeaseUntil || r.readLeaseUntil < now))
      .sort((a, b) => (a.readRequestedAt?.getTime() ?? 0) - (b.readRequestedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map(copy);
  }

  // ---- Slice 6 (ADR-371): the AI fallback's read ----

  async markAiPending(id: string, at: Date): Promise<IncomeInvoiceRecord | null> {
    const r = this.rows.get(id);
    if (!r || r.status !== 'TO_REVIEW' || r.readStatus !== 'DONE' || r.aiReadStatus !== 'NONE') return null;
    Object.assign(r, { aiReadStatus: 'PENDING', aiReadRequestedAt: at, aiReadFailReason: null });
    return copy(r);
  }

  async claimAiRead(id: string, now: Date, leaseMs: number): Promise<ClaimIncomeInvoiceReadResult> {
    const r = this.rows.get(id);
    if (!r || r.aiReadStatus !== 'PENDING') return { kind: 'none' };
    if (r.aiReadLeaseUntil && r.aiReadLeaseUntil >= now) return { kind: 'busy' };
    Object.assign(r, { aiReadLeaseUntil: new Date(now.getTime() + leaseMs), aiReadAttempts: r.aiReadAttempts + 1 });
    return { kind: 'claimed', record: copy(r) };
  }

  async releaseAiRead(id: string): Promise<void> {
    const r = this.rows.get(id);
    if (r && r.aiReadStatus === 'PENDING') r.aiReadLeaseUntil = null;
  }

  async finishAiRead(id: string, outcome: FinishIncomeInvoiceAiReadOutcome): Promise<FinishIncomeInvoiceReadResult> {
    const r = this.rows.get(id);
    if (!r) return { kind: 'not_found' };
    if (r.aiReadStatus !== 'PENDING') return { kind: 'not_pending' };
    r.aiReadLeaseUntil = null;
    if (r.status !== 'TO_REVIEW') {
      r.aiReadStatus = 'SKIPPED';
      return { kind: 'skipped', record: copy(r) };
    }
    if (outcome.status === 'DONE') Object.assign(r, { aiReadStatus: 'DONE', aiReadFailReason: null, ...(outcome.read ? { read: structuredClone(outcome.read), readNumber: readNumberOf(outcome.read) } : {}) });
    else Object.assign(r, { aiReadStatus: outcome.status, aiReadFailReason: outcome.failReason ?? null });
    return { kind: 'saved', record: copy(r) };
  }

  async listAiPendingForSweep(now: Date, limit: number): Promise<IncomeInvoiceRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.aiReadStatus === 'PENDING' && (!r.aiReadLeaseUntil || r.aiReadLeaseUntil < now))
      .sort((a, b) => (a.aiReadRequestedAt?.getTime() ?? 0) - (b.aiReadRequestedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map(copy);
  }

  async saveSuggestion(id: string, suggestion: IncomeInvoiceSuggestion | null): Promise<boolean> {
    const r = this.rows.get(id);
    if (!r || r.status !== 'TO_REVIEW') return false;
    r.suggestion = suggestion ? structuredClone(suggestion) : null;
    return true;
  }

  async listForCleanup(bounds: IncomeInvoiceCleanupBounds, limit: number): Promise<IncomeInvoiceRecord[]> {
    return [...this.rows.values()]
      .filter((r) => dueForCleanup(r, bounds))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map(copy);
  }

  async removeForCleanup(id: string, bounds: IncomeInvoiceCleanupBounds): Promise<{ storageKey: string } | null> {
    const r = this.rows.get(id);
    if (!r || !dueForCleanup(r, bounds)) return null;
    const { storageKey } = r;
    if (r.status === 'PENDING_UPLOAD') this.rows.delete(id);
    else Object.assign(r, { storageKey: '', purgeAfter: null });
    return { storageKey };
  }

  async claimForApproval(input: ClaimIncomeInvoiceForApprovalInput): Promise<ClaimIncomeInvoiceForApprovalResult> {
    const r = this.rows.get(input.id);
    if (!r || r.organizationId !== input.organizationId) return { kind: 'not_found' };
    if (r.status === 'APPROVED') return { kind: 'already_approved', record: copy(r), outcome: r.outcome ? structuredClone(r.outcome) : null };
    if (r.status !== 'TO_REVIEW') return { kind: 'not_reviewable', record: copy(r) };
    if (input.expected && !matchesExpected(r, input.expected)) return { kind: 'stale', record: copy(r) };
    Object.assign(r, { status: 'APPROVED', outcome: structuredClone(input.outcome), approvedAt: input.at, approvedByUserId: input.userId, approvedNumber: input.number ?? null, version: r.version + 1 });
    return { kind: 'claimed', record: copy(r) };
  }

  /** MUT-507 review: `approvedCreditNoteTx`'s answer: the oldest approved credit note of the profile with this number. */
  approvedCreditNote(organizationId: string, number: string, excludeIds: readonly string[]): { receivableId: string | null } | null {
    const found = [...this.rows.values()]
      .filter((r) => r.organizationId === organizationId && r.status === 'APPROVED' && r.approvedNumber === number && r.outcome?.action === 'credit' && !excludeIds.includes(r.id))
      .sort((a, b) => (a.approvedAt?.getTime() ?? 0) - (b.approvedAt?.getTime() ?? 0) || (a.id < b.id ? -1 : 1))[0];
    return found ? { receivableId: found.outcome?.receivableId ?? null } : null;
  }

  // ---- MUT-1297 (ADR-458): emailed copies ----

  async existingContentHashes(organizationId: string, hashes: readonly string[], since: Date): Promise<Set<string>> {
    const wanted = new Set(hashes);
    return new Set(
      [...this.rows.values()].filter((r) => r.organizationId === organizationId && wanted.has(r.contentSha256) && INCOME_INVOICE_HELD_STATUSES.includes(r.status) && r.createdAt >= since).map((r) => r.contentSha256),
    );
  }

  async sameNumber(organizationId: string, query: { docType: IncomeInvoiceDocType; readNumber: string; excludeId: string }): Promise<IncomeInvoiceRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.organizationId === organizationId && r.id !== query.excludeId && r.readNumber === query.readNumber && r.docType === query.docType && INCOME_INVOICE_LIVE_STATUSES.includes(r.status))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map(copy);
  }

  async closeAsDuplicate(id: string, duplicateOf: string | null, at: Date, purgeAfter: Date): Promise<boolean> {
    const r = this.rows.get(id);
    if (!r || r.status !== 'TO_REVIEW' || r.source !== 'EMAIL' || r.version !== 1 || r.edited !== null) return false;
    Object.assign(r, { status: 'DISCARDED', discardReason: 'DUPLICATE', duplicateOf, discardedAt: at, purgeAfter });
    return true;
  }

  /** MUT-1297: the copies store files its items here, inside its own all-or-nothing step (not a repository method). */
  insertRows(records: readonly IncomeInvoiceRecord[]): void {
    for (const r of records) if (this.rows.has(r.id)) throw new Error(`income invoice ${r.id} exists`);
    for (const r of records) this.rows.set(r.id, structuredClone(r));
  }

  /** MUT-1297: a copies row deleted (30 days) leaves its items naming none (SET NULL). */
  forgetCopyEmails(ids: ReadonlySet<string>): void {
    for (const r of this.rows.values()) if (r.copyEmailId && ids.has(r.copyEmailId)) r.copyEmailId = null;
  }

  async matchFacts(organizationId: string, query: IncomeInvoiceMatchFactsQuery): Promise<IncomeInvoiceMatchFacts> {
    return this.#matchFactsOf(organizationId, query);
  }

  async approvalClients(organizationId: string, query: { taxIds: readonly string[]; byName: boolean }): Promise<IncomeInvoiceApprovalClients> {
    if (query.taxIds.length === 0 && !query.byName) return { withTaxId: [], active: [] };
    const taxIds = new Set(query.taxIds);
    const active = [...this.#customers()]
      .filter((c) => c.organizationId === organizationId && c.status === 'ACTIVE')
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .map((c) => ({ id: c.id, name: c.name, taxId: c.taxId ?? null }));
    return { withTaxId: active.filter((c) => c.taxId !== null && taxIds.has(c.taxId)), active: query.byName ? active.slice(0, CLIENT_NAME_SCAN_MAX) : [] };
  }

  /** A person's write on a TO_REVIEW item of the profile. */
  private write(organizationId: string, id: string, apply: (r: IncomeInvoiceRecord) => IncomeInvoiceWriteResult): IncomeInvoiceWriteResult {
    const r = this.rows.get(id);
    if (!r || r.organizationId !== organizationId) return { kind: 'not_found' };
    if (r.status !== 'TO_REVIEW') return { kind: 'not_reviewable', record: copy(r) };
    return apply(r);
  }
}
