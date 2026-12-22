import { randomUUID } from 'node:crypto';
import type { CaseEvidenceRecord, CaseEvidenceRepository, CollectionCaseRecord, CollectionCaseRepository } from '../collections/records.js';
import type { AttachmentRecord, CustomerRecord } from './ports.js';

const EVIDENCE_FILE = 'CASE_EVIDENCE';
const isEvidenceFile = (f: AttachmentRecord | undefined): f is AttachmentRecord => f !== undefined && (f.kind as string) === EVIDENCE_FILE;

/**
 * MUT-2323 (epic MUT-2321): collection files and their evidence on the memory store. Files share the store's files map
 * (kind CASE_EVIDENCE, which every attachments read leaves out). Hosted only, so not in snapshot()/restore().
 */
export class MemoryCollectionCases implements CollectionCaseRepository {
  readonly #rows = new Map<string, CollectionCaseRecord>();
  constructor(private readonly custs: Map<string, CustomerRecord>) {}

  get: CollectionCaseRepository['get'] = async (organizationId, customerId, currency) => {
    const row = [...this.#rows.values()].find((r) => r.organizationId === organizationId && r.customerId === customerId && r.currency === currency);
    return row ? { ...row } : null;
  };

  listOf: CollectionCaseRepository['listOf'] = async (organizationId) => [...this.#rows.values()].filter((r) => r.organizationId === organizationId).map((r) => ({ ...r }));

  set: CollectionCaseRepository['set'] = async ({ organizationId, customerId, currency, patch, at }) => {
    const customer = this.custs.get(customerId);
    if (!customer || customer.organizationId !== organizationId) throw new Error('collection_cases.customerId');
    let row = [...this.#rows.values()].find((r) => r.organizationId === organizationId && r.customerId === customerId && r.currency === currency);
    if (!row) {
      row = { id: randomUUID(), organizationId, customerId, currency, dismissedAt: null, dismissedUntil: null, dismissedByUserId: null, actedAt: null, actedByUserId: null, lastExportedAt: null, readyNotedAt: null, createdAt: at, updatedAt: at };
      this.#rows.set(row.id, row);
    }
    Object.assign(row, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)), { updatedAt: at });
    return { ...row };
  };
}

export class MemoryCaseEvidence implements CaseEvidenceRepository {
  readonly #rows = new Map<string, CaseEvidenceRecord>();
  constructor(
    private readonly files: Map<string, AttachmentRecord>,
    private readonly custs: Map<string, CustomerRecord>,
  ) {}

  #withFile(e: CaseEvidenceRecord): { evidence: CaseEvidenceRecord; file: AttachmentRecord } | null {
    const f = this.files.get(e.attachmentId);
    return isEvidenceFile(f) ? { evidence: { ...e }, file: { ...f } } : null;
  }

  start: CaseEvidenceRepository['start'] = async (input) => {
    const customer = this.custs.get(input.customerId);
    if (!customer || customer.organizationId !== input.organizationId) throw new Error('case_evidence.customerId');
    const file = { id: input.attachmentId, organizationId: input.organizationId, kind: EVIDENCE_FILE as unknown as AttachmentRecord['kind'], filename: input.filename, mimeType: input.mimeType, sizeBytes: input.sizeBytes, storageKey: input.storageKey, customerId: null, projectId: null, paymentId: null, invoiceNumber: null, invoiceDate: null, uploadedByKeyId: null, requestId: input.requestId, status: 'PENDING_UPLOAD', createdAt: input.at, completedAt: null, deletedAt: null } as AttachmentRecord;
    this.files.set(file.id, file);
    const evidence: CaseEvidenceRecord = { id: input.id, organizationId: input.organizationId, customerId: input.customerId, currency: input.currency, kind: input.kind, attachmentId: file.id, createdAt: input.at, createdByUserId: input.userId, deletedAt: null };
    this.#rows.set(evidence.id, evidence);
    return { evidence: { ...evidence }, file: { ...file } };
  };

  get: CaseEvidenceRepository['get'] = async (organizationId, id) => {
    const e = this.#rows.get(id);
    return e && e.organizationId === organizationId && !e.deletedAt ? this.#withFile(e) : null;
  };

  completeFile: CaseEvidenceRepository['completeFile'] = async (organizationId, id, at, generation) => {
    const e = this.#rows.get(id);
    if (!e || e.organizationId !== organizationId || e.deletedAt) return null;
    const f = this.files.get(e.attachmentId);
    if (!isEvidenceFile(f) || f.deletedAt) return null;
    if (f.status !== 'READY') {
      f.status = 'READY';
      f.completedAt = at;
      if (generation) Object.assign(f, { objectGeneration: generation });
    }
    return { ...f };
  };

  listOf: CaseEvidenceRepository['listOf'] = async (organizationId, customerId, currency) =>
    [...this.#rows.values()]
      .filter((e) => e.organizationId === organizationId && e.customerId === customerId && !e.deletedAt && (e.currency === null || e.currency === currency))
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .flatMap((e) => this.#withFile(e) ?? []);

  remove: CaseEvidenceRepository['remove'] = async ({ organizationId, id, at }) => {
    const e = this.#rows.get(id);
    if (!e || e.organizationId !== organizationId || e.deletedAt) return null;
    e.deletedAt = at;
    const f = this.files.get(e.attachmentId);
    if (isEvidenceFile(f) && !f.deletedAt) f.deletedAt = at;
    return { ...e };
  };

  purgeOld: CaseEvidenceRepository['purgeOld'] = async (before) => {
    const keys: string[] = [];
    for (const [id, e] of this.#rows) {
      if (!e.deletedAt || e.deletedAt.getTime() >= before.getTime()) continue;
      const f = this.files.get(e.attachmentId);
      if (isEvidenceFile(f)) {
        keys.push(f.storageKey);
        this.files.delete(f.id);
      }
      this.#rows.delete(id);
    }
    return keys;
  };
}
