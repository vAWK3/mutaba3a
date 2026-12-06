import { usageEvent } from '../usage/event.js';
import { usageMonthOf } from '../usage/month.js';
import type { MemoryUsage } from './memory-usage.js';
import { ForeignKeyViolation } from './memory.js';
import type { ExpenseReceiptRecord, FileInboundEmailResult, GmailConfirmationRecord, InboundEmailRecord, InboundEmailRepository, NewInboundEmail } from './ports.js';

/**
 * MUT-1073 (epic MUT-1067): inbound emails in memory, one definition with the Postgres one (store-contract-inbound-emails).
 * Each method runs with no await between its read and its write: the stand-in for the row lock, the unique
 * (organizationId, dedupeKey) index and the receipts' transaction.
 */
export interface MemoryInboundEmailDeps {
  personExists: (userId: string) => boolean;
  organizationExists: (organizationId: string) => boolean;
  usage: MemoryUsage;
  /** Inserts a receipt row (the memory store's map). */
  putReceipt: (record: ExpenseReceiptRecord) => void;
  /** Every receipt row, for the counts and ids. */
  receipts: () => Iterable<ExpenseReceiptRecord>;
}

export class MemoryInboundEmails implements InboundEmailRepository {
  readonly #rows = new Map<string, InboundEmailRecord>();
  /** MUT-1088: a GMAIL_CONFIRMATION row's sealed link and expiry (the Postgres row's `gmailConfirmUrlEnc`, `expiresAt`). */
  readonly #confirmations = new Map<string, { sealed: string; expiresAt: Date }>();
  readonly #deps: MemoryInboundEmailDeps;

  constructor(deps: MemoryInboundEmailDeps) {
    this.#deps = deps;
  }

  start: InboundEmailRepository['start'] = async (input: NewInboundEmail, at) => {
    if (!this.#deps.personExists(input.userId)) throw new ForeignKeyViolation('inbound_emails.userId');
    if (!this.#deps.organizationExists(input.organizationId)) throw new ForeignKeyViolation('inbound_emails.organizationId');
    const dedupeKey = input.dedupe ? input.messageIdHash : null;
    if (dedupeKey) {
      const held = [...this.#rows.values()].find((r) => r.organizationId === input.organizationId && r.dedupeKey === dedupeKey);
      if (held) return { kind: 'exists', email: { ...held } };
    }
    if (this.#rows.has(input.id)) return { kind: 'exists', email: { ...this.#rows.get(input.id)! } };
    const row: InboundEmailRecord = {
      id: input.id,
      userId: input.userId,
      organizationId: input.organizationId,
      senderId: input.senderId,
      messageIdHash: input.messageIdHash,
      dedupeKey,
      subjectKey: input.subjectKey,
      outcome: input.outcome,
      mode: input.mode,
      subject: input.subject,
      originalDate: input.originalDate,
      receiptCount: 0,
      ignoredCount: input.ignoredCount,
      rawStorageKey: input.rawStorageKey,
      heldUntil: null,
      filedAt: null,
      shop: input.shop ?? null,
      orderRefHash: input.orderRefHash ?? null,
      receivedAt: input.receivedAt,
      createdAt: at,
      updatedAt: at,
    };
    this.#rows.set(row.id, row);
    return { kind: 'created', email: { ...row } };
  };

  orderSeen: InboundEmailRepository['orderSeen'] = async (organizationId, shop, orderRefHash, exceptId) =>
    [...this.#rows.values()].some((r) => r.id !== exceptId && r.organizationId === organizationId && r.shop === shop && r.orderRefHash === orderRefHash && ['RECEIVED', 'FILED', 'OVER_CAP'].includes(r.outcome));

  getById: InboundEmailRepository['getById'] = async (id) => {
    const row = this.#rows.get(id);
    return row ? { ...row } : null;
  };

  keptOriginal: InboundEmailRepository['keptOriginal'] = async (organizationId, id) => {
    const row = this.#rows.get(id);
    return row && row.organizationId === organizationId && row.rawStorageKey ? { id: row.id, rawStorageKey: row.rawStorageKey } : null;
  };

  file: InboundEmailRepository['file'] = async (input, at): Promise<FileInboundEmailResult> => {
    const row = this.#rows.get(input.inboundEmailId);
    if (!row || !(input.from as readonly string[]).includes(row.outcome)) return { kind: 'not_open', email: row ? { ...row } : null };
    // All or none: room for every receipt, checked before anything is written (Postgres rolls back instead).
    const cap = input.cap;
    if (cap !== null) {
      const used = this.#deps.usage.countNow(input.usage.subjectKey, usageMonthOf(at), 'EMAIL_RECEIPTS');
      if (used + input.receipts.length > cap) return { kind: 'cap_reached', used, cap };
    }
    const receipts: ExpenseReceiptRecord[] = input.receipts.map((r) => ({
      id: r.id,
      organizationId: input.organizationId,
      expenseId: null,
      filename: r.filename,
      mimeType: r.mimeType,
      sizeBytes: r.sizeBytes,
      status: 'READY',
      filingStatus: 'TO_REVIEW',
      receivedOn: input.receivedOn,
      storageKey: r.storageKey,
      uploadedByUserId: input.uploadedByUserId,
      suggested: null,
      approved: null,
      approvedAt: null,
      approvedByUserId: null,
      version: 1,
      requestId: input.requestId,
      createdAt: at,
      completedAt: at,
      deletedAt: null,
      readStatus: input.read ?? 'NONE',
      ...(input.read === 'PENDING' ? { readRequestedAt: at } : {}),
      contentSha256: r.contentSha256,
      objectGeneration: r.objectGeneration,
      scanStatus: 'PENDING',
      source: 'EMAIL',
      inboundEmailId: input.inboundEmailId,
    }));
    for (const receipt of receipts) {
      this.#deps.putReceipt(receipt);
      this.#deps.usage.recordNow(usageEvent(input.usage, { kind: 'EMAIL_RECEIPT', detail: input.usageDetail, entityKey: receipt.id, organizationId: input.organizationId }, at), cap);
    }
    Object.assign(row, { outcome: 'FILED', receiptCount: receipts.length, filedAt: at, heldUntil: null, updatedAt: at });
    return { kind: 'filed', email: { ...row }, receipts: receipts.map((r) => ({ ...r })) };
  };

  settle: InboundEmailRepository['settle'] = async (id, change, at) => {
    const row = this.#rows.get(id);
    if (!row || !change.from.includes(row.outcome)) return null;
    row.outcome = change.outcome;
    if (change.receiptCount !== undefined) row.receiptCount = change.receiptCount;
    if (change.ignoredCount !== undefined) row.ignoredCount = change.ignoredCount;
    if (change.rawStorageKey !== undefined) row.rawStorageKey = change.rawStorageKey;
    row.heldUntil = change.outcome === 'OVER_CAP' ? (change.heldUntil ?? row.heldUntil) : null;
    // A DUPLICATE gives up the Message-ID, as its row would have been inserted without one.
    if (change.outcome === 'DUPLICATE') row.dedupeKey = null;
    row.updatedAt = at;
    return { ...row };
  };

  #sorted(rows: InboundEmailRecord[], newestFirst: boolean): InboundEmailRecord[] {
    return rows.sort((a, b) => (newestFirst ? -1 : 1) * (a.receivedAt.getTime() - b.receivedAt.getTime() || a.id.localeCompare(b.id))).map((r) => ({ ...r }));
  }

  listForUser: InboundEmailRepository['listForUser'] = async (userId, limit) =>
    this.#sorted([...this.#rows.values()].filter((r) => r.userId === userId && r.outcome !== 'GMAIL_CONFIRMATION'), true).slice(0, limit);

  listHeld: InboundEmailRepository['listHeld'] = async (scope, now, limit) =>
    this.#sorted([...this.#rows.values()].filter((r) => r.outcome === 'OVER_CAP' && r.heldUntil !== null && r.heldUntil > now && (!scope.subjectKey || r.subjectKey === scope.subjectKey)), false).slice(0, limit);

  listHeldExpired: InboundEmailRepository['listHeldExpired'] = async (now, limit) =>
    this.#sorted([...this.#rows.values()].filter((r) => r.outcome === 'OVER_CAP' && r.heldUntil !== null && r.heldUntil <= now), false).slice(0, limit);

  listStuck: InboundEmailRepository['listStuck'] = async (before, limit) =>
    this.#sorted([...this.#rows.values()].filter((r) => r.outcome === 'RECEIVED' && r.createdAt < before), false).slice(0, limit);

  deleteOutcomeRowsBefore: InboundEmailRepository['deleteOutcomeRowsBefore'] = async (before) => {
    const pointedAt = new Set([...this.#deps.receipts()].map((r) => r.inboundEmailId).filter((id): id is string => Boolean(id)));
    let n = 0;
    for (const row of [...this.#rows.values()]) {
      if (row.receivedAt < before && row.outcome !== 'RECEIVED' && row.outcome !== 'OVER_CAP' && !pointedAt.has(row.id)) {
        this.#rows.delete(row.id);
        this.#confirmations.delete(row.id);
        n += 1;
      }
    }
    return n;
  };

  receiptIdsOf: InboundEmailRepository['receiptIdsOf'] = async (ids) => {
    const wanted = new Set(ids);
    const out = new Map<string, string[]>();
    const live = [...this.#deps.receipts()].filter((r) => r.inboundEmailId && wanted.has(r.inboundEmailId) && !r.deletedAt);
    live.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    for (const r of live) out.set(r.inboundEmailId!, [...(out.get(r.inboundEmailId!) ?? []), r.id]);
    return out;
  };

  saveGmailConfirmation: InboundEmailRepository['saveGmailConfirmation'] = async (input, at) => {
    const made = await this.start(
      { ...input, dedupe: true, outcome: 'NO_RECEIPT', mode: 'MANUAL', subject: null, originalDate: null, ignoredCount: 0, rawStorageKey: null },
      at,
    );
    if (made.kind === 'exists') return 'exists';
    this.#rows.get(input.id)!.outcome = 'GMAIL_CONFIRMATION';
    this.#confirmations.set(input.id, { sealed: input.sealed, expiresAt: input.expiresAt });
    return 'created';
  };

  listGmailConfirmations: InboundEmailRepository['listGmailConfirmations'] = async (userId, now) => {
    const out: GmailConfirmationRecord[] = [];
    for (const row of this.#sorted([...this.#rows.values()].filter((r) => r.userId === userId && r.outcome === 'GMAIL_CONFIRMATION'), true)) {
      const c = this.#confirmations.get(row.id);
      if (c && c.expiresAt > now) out.push({ id: row.id, userId: row.userId, senderId: row.senderId, sealed: c.sealed, expiresAt: c.expiresAt, receivedAt: row.receivedAt });
    }
    return out;
  };

  dismissGmailConfirmation: InboundEmailRepository['dismissGmailConfirmation'] = async (userId, id) => {
    const row = this.#rows.get(id);
    if (!row || row.userId !== userId || row.outcome !== 'GMAIL_CONFIRMATION') return false;
    this.#rows.delete(id);
    this.#confirmations.delete(id);
    return true;
  };

  deleteExpiredGmailConfirmations: InboundEmailRepository['deleteExpiredGmailConfirmations'] = async (now) => {
    let n = 0;
    for (const [id, c] of [...this.#confirmations]) {
      if (c.expiresAt > now) continue;
      this.#rows.delete(id);
      this.#confirmations.delete(id);
      n += 1;
    }
    return n;
  };

  /** Account deletion: the person's rows, and every row in a deleted profile (ON DELETE CASCADE). */
  forget(userId: string, deletedOrganizationIds: ReadonlySet<string>): void {
    for (const [id, row] of this.#rows) {
      if (row.userId !== userId && !deletedOrganizationIds.has(row.organizationId)) continue;
      this.#rows.delete(id);
      this.#confirmations.delete(id);
    }
  }
}
