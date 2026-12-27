import { isOpen } from '../document-requests/records.js';
import { listNameKey, MAX_LISTS, type DocumentRequestBatchRepository, type RequestListRecord, type BatchClientRecord, type BatchRecord } from '../document-requests/batches.js';
import type { MemoryDocumentRequests } from './memory-document-requests.js';
import { ForeignKeyViolation } from './memory.js';
import type { Organization } from './ports.js';

const newest = (a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id);

const clientKey = (batchId: string, organizationId: string) => `${batchId}:${organizationId}`;

/** MUT-2689 (ADR-802): saved document lists and batches on the memory store. */
export class MemoryDocumentRequestBatches implements DocumentRequestBatchRepository {
  readonly #lists = new Map<string, RequestListRecord>();
  readonly #batches = new Map<string, BatchRecord>();
  /** By batch and client. */
  readonly #clients = new Map<string, BatchClientRecord>();

  constructor(
    private readonly orgs: Map<string, Organization>,
    private readonly requests: MemoryDocumentRequests,
  ) {}

  /** The profile and account purges: an office's lists and batches, and a client out of every batch. */
  dropOrganizations(ids: ReadonlySet<string>): void {
    for (const rows of [this.#lists, this.#batches]) for (const [id, r] of rows) if (ids.has(r.organizationId)) rows.delete(id);
    for (const [key, c] of this.#clients) if (ids.has(c.organizationId) || !this.#batches.has(c.batchId)) this.#clients.delete(key);
  }

  /** A deleted person's id leaves the rows (PURGE_UNKEYED_USER_COLUMNS). */
  forgetUser(userId: string): void {
    for (const rows of [this.#lists, this.#batches]) for (const r of rows.values()) if (r.createdByUserId === userId) r.createdByUserId = null;
    for (const c of this.#clients.values()) if (c.userId === userId) c.userId = null;
  }

  #listOf = (organizationId: string, id: string) => (this.#lists.get(id)?.organizationId === organizationId ? this.#lists.get(id)! : null);
  #batchOf = (organizationId: string, id: string) => (this.#batches.get(id)?.organizationId === organizationId ? this.#batches.get(id)! : null);
  #taken = (organizationId: string, name: string, but: string | null) => [...this.#lists.values()].some((l) => l.organizationId === organizationId && l.id !== but && listNameKey(l.name) === listNameKey(name));

  listsOf: DocumentRequestBatchRepository['listsOf'] = async (organizationId) => {
    const order = (l: RequestListRecord) => listNameKey(l.name);
    return structuredClone([...this.#lists.values()].filter((l) => l.organizationId === organizationId).sort((a, b) => (order(a) < order(b) ? -1 : order(a) > order(b) ? 1 : a.id.localeCompare(b.id))));
  };
  getList: DocumentRequestBatchRepository['getList'] = async (organizationId, id) => structuredClone(this.#listOf(organizationId, id));
  createList: DocumentRequestBatchRepository['createList'] = async (list) => {
    if (!this.orgs.has(list.organizationId)) throw new ForeignKeyViolation('document_request_lists.organizationId');
    const there = this.#listOf(list.organizationId, list.id);
    if (there) return { kind: 'saved', list: structuredClone(there) };
    if ([...this.#lists.values()].filter((l) => l.organizationId === list.organizationId).length >= MAX_LISTS) return { kind: 'full' };
    if (this.#taken(list.organizationId, list.name, null)) return { kind: 'taken' };
    this.#lists.set(list.id, structuredClone(list));
    return { kind: 'saved', list: structuredClone(list) };
  };
  updateList: DocumentRequestBatchRepository['updateList'] = async (organizationId, id, { name, documents }, at) => {
    const list = this.#listOf(organizationId, id);
    if (!list) return { kind: 'missing' };
    if (name !== undefined && this.#taken(organizationId, name, id)) return { kind: 'taken' };
    Object.assign(list, { updatedAt: at, ...(name === undefined ? {} : { name }), ...(documents ? { documents: structuredClone(documents) } : {}) });
    return { kind: 'saved', list: structuredClone(list) };
  };
  deleteList: DocumentRequestBatchRepository['deleteList'] = async (organizationId, id) => this.#listOf(organizationId, id) !== null && this.#lists.delete(id);

  create: DocumentRequestBatchRepository['create'] = async (batch, clients) => {
    for (const id of [batch.organizationId, ...clients.map((c) => c.organizationId)]) if (!this.orgs.has(id)) throw new ForeignKeyViolation('document_request_batches.organizationId');
    if (!this.#batches.has(batch.id)) {
      this.#batches.set(batch.id, structuredClone(batch));
      for (const c of clients) this.#clients.set(clientKey(c.batchId, c.organizationId), structuredClone(c));
    }
    return structuredClone(this.#batchOf(batch.organizationId, batch.id));
  };
  get: DocumentRequestBatchRepository['get'] = async (organizationId, id) => structuredClone(this.#batchOf(organizationId, id));
  #clientsOf = (id: string) => [...this.#clients.values()].filter((c) => c.batchId === id).sort((a, b) => a.position - b.position);
  clientsOf: DocumentRequestBatchRepository['clientsOf'] = async (organizationId, id) => (this.#batchOf(organizationId, id) ? structuredClone(this.#clientsOf(id)) : []);
  list: DocumentRequestBatchRepository['list'] = async (organizationId, clientIds, { before, limit }) => {
    const wanted = new Set(clientIds);
    const batches = [...this.#batches.values()].filter((r) => r.organizationId === organizationId && this.#clientsOf(r.id).some((c) => wanted.has(c.organizationId)) && (!before || newest(before, r) < 0));
    return structuredClone(batches.sort(newest).slice(0, limit));
  };
  nextWaiting: DocumentRequestBatchRepository['nextWaiting'] = async (id) => structuredClone(this.#clientsOf(id).find((c) => c.state === 'WAITING') ?? null);
  settle: DocumentRequestBatchRepository['settle'] = async (id, clientId, result) => {
    const client = this.#clients.get(clientKey(id, clientId));
    if (client?.state !== 'WAITING') return false;
    Object.assign(client, { state: result.state, reason: result.state === 'NOT_SENT' ? result.reason : null });
    return true;
  };
  hold: DocumentRequestBatchRepository['hold'] = async (id, heldReason) => {
    const batch = this.#batches.get(id);
    if (batch) batch.heldReason = heldReason;
  };
  again: DocumentRequestBatchRepository['again'] = async (organizationId, id, clientIds, userId) => {
    const batch = this.#batchOf(organizationId, id);
    if (!batch) return 0;
    const back = this.#clientsOf(id).filter((c) => clientIds.includes(c.organizationId) && c.state !== 'ASKED');
    for (const c of back) Object.assign(c, { state: 'WAITING', reason: null, userId });
    if (back.length > 0) batch.heldReason = null;
    return back.length;
  };
  requestsOf: DocumentRequestBatchRepository['requestsOf'] = async (organizationId, ids) => this.requests.askedBy(organizationId, (r) => r.status !== 'SENDING' && ids.includes(r.id));
  openRequests: DocumentRequestBatchRepository['openRequests'] = async (organizationId, clientIds) => this.requests.askedBy(organizationId, (r) => isOpen(r.status) && clientIds.includes(r.organizationId)).sort(newest);
}
