import { hardCapOf } from '../usage/caps.js';
import { usageEvent } from '../usage/event.js';
import { ForeignKeyViolation } from './memory.js';
import { freshIncomeInvoiceFields, incomeInvoiceUsageKey, type MemoryIncomeInvoices } from './memory-income-invoices.js';
import type { MemoryUsage } from './memory-usage.js';
import type {
  FileInvoiceCopyInput,
  IncomeInvoiceRecord,
  InvoiceCopyAddressRecord,
  InvoiceCopyEmailOutcome,
  InvoiceCopyEmailRecord,
  InvoiceCopyFile,
  InvoiceCopyRepository,
} from './ports.js';

/** Rows that still hold something (a task in flight, or a held email's original): never deleted by age. */
const HOLDING: readonly InvoiceCopyEmailOutcome[] = ['RECEIVED', 'OVER_CAP'];

export interface MemoryInvoiceCopiesDeps {
  incomeInvoices: MemoryIncomeInvoices;
  usage: MemoryUsage;
  organizationExists: (organizationId: string) => boolean;
}

/**
 * MUT-1297 (ADR-458): invoice copies by email in memory, one definition with the Postgres one (the shared contract
 * tests). Every method runs with no await between its read and its write, the memory store's stand-in for a
 * transaction; `file` refuses at the cap before it writes anything.
 */
export class MemoryInvoiceCopies implements InvoiceCopyRepository {
  readonly #addresses = new Map<string, InvoiceCopyAddressRecord>();
  readonly #emails = new Map<string, InvoiceCopyEmailRecord>();
  readonly #deps: MemoryInvoiceCopiesDeps;

  constructor(deps: MemoryInvoiceCopiesDeps) {
    this.#deps = deps;
  }

  /** Account purge: the deleted profiles' rows go (ON DELETE CASCADE). */
  dropProfiles(deleted: ReadonlySet<string>): void {
    for (const [id, a] of this.#addresses) if (deleted.has(a.organizationId)) this.#addresses.delete(id);
    for (const [id, e] of this.#emails) if (deleted.has(e.organizationId)) this.#emails.delete(id);
  }

  /** Account purge: the person no longer owns an address (SET NULL). */
  forgetUser(userId: string): void {
    for (const a of this.#addresses.values()) if (a.ownerUserId === userId) a.ownerUserId = null;
  }

  #live(organizationId: string): InvoiceCopyAddressRecord | undefined {
    return [...this.#addresses.values()].find((a) => a.organizationId === organizationId && a.status !== 'REPLACED');
  }

  #newAddress(organizationId: string, ownerUserId: string, localPart: string, at: Date): InvoiceCopyAddressRecord {
    if ([...this.#addresses.values()].some((a) => a.localPart === localPart)) throw new Error('invoice_copy_addresses.localPart is taken');
    const row: InvoiceCopyAddressRecord = { id: crypto.randomUUID(), organizationId, localPart, status: 'ON', ownerUserId, replacedAt: null, createdAt: at, updatedAt: at };
    this.#addresses.set(row.id, row);
    return row;
  }

  liveAddress: InvoiceCopyRepository['liveAddress'] = async (organizationId) => {
    const a = this.#live(organizationId);
    return a ? { ...a } : null;
  };

  ensureAddress: InvoiceCopyRepository['ensureAddress'] = async (organizationId, ownerUserId, localPart, at) => {
    if (!this.#deps.organizationExists(organizationId)) throw new ForeignKeyViolation('invoice_copy_addresses.organizationId');
    const live = this.#live(organizationId);
    if (live) return { address: { ...live }, created: false };
    return { address: { ...this.#newAddress(organizationId, ownerUserId, localPart, at) }, created: true };
  };

  setEnabled: InvoiceCopyRepository['setEnabled'] = async (organizationId, enabled, actorUserId, at) => {
    const live = this.#live(organizationId);
    if (!live) return null;
    const status = enabled ? 'ON' : 'OFF';
    if (live.status === status) return { address: { ...live }, changed: false };
    Object.assign(live, { status, updatedAt: at, ...(enabled ? { ownerUserId: actorUserId } : {}) });
    return { address: { ...live }, changed: true };
  };

  replace: InvoiceCopyRepository['replace'] = async (organizationId, newLocalPart, actorUserId, at) => {
    const live = this.#live(organizationId);
    if (!live) return null;
    if ([...this.#addresses.values()].some((a) => a.localPart === newLocalPart)) throw new Error('invoice_copy_addresses.localPart is taken');
    Object.assign(live, { status: 'REPLACED', replacedAt: at, updatedAt: at });
    const to = this.#newAddress(organizationId, actorUserId, newLocalPart, at);
    return { from: { ...live }, to: { ...to } };
  };

  replacedSince: InvoiceCopyRepository['replacedSince'] = async (organizationId, since) =>
    [...this.#addresses.values()].filter((a) => a.organizationId === organizationId && a.status === 'REPLACED' && a.replacedAt !== null && a.replacedAt >= since).length;

  addressByLocalPart: InvoiceCopyRepository['addressByLocalPart'] = async (localPart) => {
    const a = [...this.#addresses.values()].find((x) => x.localPart === localPart);
    return a ? { ...a } : null;
  };

  startEmail: InvoiceCopyRepository['startEmail'] = async (input, at) => {
    if (!this.#addresses.has(input.addressId)) throw new ForeignKeyViolation('invoice_copy_emails.addressId');
    const dedupeKey = input.dedupe ? input.messageIdHash : null;
    if (dedupeKey) {
      const held = [...this.#emails.values()].find((e) => e.addressId === input.addressId && e.dedupeKey === dedupeKey);
      if (held) return { kind: 'exists', email: { ...held } };
    }
    const existing = this.#emails.get(input.id);
    if (existing) return { kind: 'exists', email: { ...existing } };
    const row: InvoiceCopyEmailRecord = {
      id: input.id,
      organizationId: input.organizationId,
      addressId: input.addressId,
      messageIdHash: input.messageIdHash,
      dedupeKey,
      subjectKey: input.subjectKey,
      outcome: input.outcome,
      subject: input.subject,
      itemCount: 0,
      ignoredCount: input.ignoredCount,
      rawStorageKey: input.rawStorageKey,
      heldUntil: null,
      receivedAt: input.receivedAt,
      createdAt: at,
      updatedAt: at,
    };
    this.#emails.set(row.id, row);
    return { kind: 'started', email: { ...row } };
  };

  getEmail: InvoiceCopyRepository['getEmail'] = async (id) => {
    const e = this.#emails.get(id);
    return e ? { ...e } : null;
  };

  #item(input: Pick<FileInvoiceCopyInput, 'emailId' | 'organizationId' | 'uploadedByUserId'>, file: InvoiceCopyFile, at: Date): IncomeInvoiceRecord {
    const { generation, ...rest } = file;
    return {
      ...freshIncomeInvoiceFields(),
      ...rest,
      organizationId: input.organizationId,
      uploadBatchId: null,
      source: 'EMAIL',
      status: 'TO_REVIEW',
      uploadedByUserId: input.uploadedByUserId,
      createdAt: at,
      objectGeneration: generation,
      copyEmailId: input.emailId,
    };
  }

  file: InvoiceCopyRepository['file'] = async (input, at) => {
    const row = this.#emails.get(input.emailId);
    if (!row || row.organizationId !== input.organizationId || !input.from.includes(row.outcome)) return { kind: 'not_open', email: row ? { ...row } : null };
    const items = input.files.map((f) => ({ ...this.#item(input, f, at), readStatus: 'PENDING' as const, readRequestedAt: at }));
    if (input.usage) {
      const usage = input.usage;
      const events = items.map((item) => usageEvent(usage, { kind: 'SCAN', detail: 'INVOICE', entityKey: incomeInvoiceUsageKey(item.id), organizationId: input.organizationId }, at));
      // All or nothing: at the cap the memory usage writes nothing, and nothing below runs.
      const counted = this.#deps.usage.recordManyNow(events, hardCapOf(usage.plan, 'SCANS', usage.caps, usage.limits));
      if (counted.kind === 'cap_reached') return { kind: 'plan_limit', used: counted.used, cap: counted.cap };
    }
    this.#deps.incomeInvoices.insertRows(items);
    Object.assign(row, { outcome: 'FILED', itemCount: items.length, heldUntil: null, updatedAt: at });
    return { kind: 'filed', email: { ...row }, items: items.map((i) => structuredClone(i)) };
  };

  fileUnread: InvoiceCopyRepository['fileUnread'] = async (input, at) => {
    const row = this.#emails.get(input.emailId);
    if (!row || row.organizationId !== input.organizationId || !input.from.includes(row.outcome)) return { kind: 'not_open', email: row ? { ...row } : null };
    const item: IncomeInvoiceRecord = { ...this.#item(input, input.file, at), readStatus: 'FAILED', readFailReason: 'no_attachment' };
    this.#deps.incomeInvoices.insertRows([item]);
    Object.assign(row, { outcome: 'NO_ATTACHMENT', itemCount: 1, updatedAt: at });
    return { kind: 'filed', email: { ...row }, items: [structuredClone(item)] };
  };

  settle: InvoiceCopyRepository['settle'] = async (id, input, at) => {
    const row = this.#emails.get(id);
    if (!row || !input.from.includes(row.outcome)) return false;
    Object.assign(row, {
      outcome: input.outcome,
      updatedAt: at,
      ...(input.rawStorageKey !== undefined ? { rawStorageKey: input.rawStorageKey } : {}),
      ...(input.heldUntil !== undefined ? { heldUntil: input.heldUntil } : {}),
    });
    return true;
  };

  recent: InvoiceCopyRepository['recent'] = async (organizationId, since, limit) => {
    const rows = [...this.#emails.values()]
      .filter((e) => e.organizationId === organizationId && e.receivedAt >= since)
      .sort((a, b) => b.receivedAt.getTime() - a.receivedAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, limit);
    const all = this.#deps.incomeInvoices.allRows();
    return rows.map((email) => ({
      email: { ...email },
      items: all
        .filter((i) => i.copyEmailId === email.id)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
        .map((i) => structuredClone(i)),
    }));
  };

  countSince: InvoiceCopyRepository['countSince'] = async (addressId, since) => [...this.#emails.values()].filter((e) => e.addressId === addressId && e.receivedAt >= since).length;

  listHeld: InvoiceCopyRepository['listHeld'] = async (scope, now, limit) =>
    [...this.#emails.values()]
      .filter((e) => e.outcome === 'OVER_CAP' && (!e.heldUntil || e.heldUntil > now) && (!scope.subjectKey || e.subjectKey === scope.subjectKey))
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((e) => ({ ...e }));

  listHeldExpired: InvoiceCopyRepository['listHeldExpired'] = async (now, limit) =>
    [...this.#emails.values()]
      .filter((e) => e.outcome === 'OVER_CAP' && e.heldUntil !== null && e.heldUntil <= now)
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((e) => ({ ...e }));

  listStuck: InvoiceCopyRepository['listStuck'] = async (before, limit) =>
    [...this.#emails.values()]
      .filter((e) => e.outcome === 'RECEIVED' && e.receivedAt < before)
      .sort((a, b) => a.receivedAt.getTime() - b.receivedAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((e) => ({ ...e }));

  deleteRowsBefore: InvoiceCopyRepository['deleteRowsBefore'] = async (before) => {
    const gone = new Set<string>();
    for (const [id, e] of this.#emails) {
      if (e.receivedAt < before && !HOLDING.includes(e.outcome)) {
        this.#emails.delete(id);
        gone.add(id);
      }
    }
    if (gone.size > 0) this.#deps.incomeInvoices.forgetCopyEmails(gone);
    return gone.size;
  };
}
