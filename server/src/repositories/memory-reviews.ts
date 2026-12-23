import type {
  ApprovedReviewRow,
  NewReviewEvent,
  ReviewDecisionRecord,
  ReviewerProfileRecord,
  ReviewEventRecord,
  ReviewItemRecord,
  ReviewItemState,
  ReviewListFilter,
  ReviewNoteRecord,
  ReviewPlan,
  ReviewRefusal,
  ReviewRepository,
  ReviewStatus,
  ReviewTransactResult,
  ReviewVersionRecord,
} from '../reviews/records.js';

const clone = <T>(v: T): T => structuredClone(v);

/**
 * MUT-2257 (ADR-661): the review desk on the memory store, for tests. Server only: the signed-out portal never mounts
 * the review routes, so nothing here is in snapshot()/restore(). Decisions and events are only ever appended, as the
 * Postgres triggers enforce. A rule runs synchronously between reads and writes, so a plan is atomic here too.
 */
export class MemoryReviews implements ReviewRepository {
  readonly #items = new Map<string, ReviewItemRecord>();
  readonly #versions = new Map<string, ReviewVersionRecord[]>();
  readonly #decisions: Omit<ReviewDecisionRecord, 'withdrawnAt'>[] = [];
  readonly #events: ReviewEventRecord[] = [];
  readonly #notes = new Map<string, ReviewNoteRecord[]>();
  readonly #reviewers = new Map<string, Date>();
  readonly #profiles = new Map<string, ReviewerProfileRecord>();
  readonly #seen = new Map<string, Date>();

  readonly #userExists: (id: string) => boolean;

  constructor(userExists: (id: string) => boolean) {
    this.#userExists = userExists;
  }

  /** The account purge: the person's role and profile go; their id leaves the records (PURGE_UNKEYED_USER_COLUMNS). */
  forgetUser(userId: string): void {
    this.#reviewers.delete(userId);
    this.#profiles.delete(userId);
    for (const item of this.#items.values()) if (item.reviewerUserId === userId) item.reviewerUserId = null;
    for (const d of this.#decisions) {
      if (d.reviewerUserId === userId) d.reviewerUserId = null;
      if (d.recordedByUserId === userId) d.recordedByUserId = null;
    }
    for (const e of this.#events) if (e.actorId === userId) e.actorId = null;
  }

  #state(id: string): ReviewItemState | null {
    const item = this.#items.get(id);
    if (!item) return null;
    const withdrawn = new Map(this.#events.filter((e) => e.itemId === id && e.action === 'decision_withdrawn').map((e) => [String(e.metadata?.['decisionId']), e.createdAt]));
    return clone({
      item,
      versions: [...(this.#versions.get(id) ?? [])].sort((a, b) => a.n - b.n),
      decisions: this.#decisions.filter((d) => d.itemId === id).map((d) => ({ ...d, withdrawnAt: withdrawn.get(d.id) ?? null })),
      notes: [...(this.#notes.get(id) ?? [])],
    });
  }

  #append(events: readonly NewReviewEvent[]): void {
    for (const e of events) this.#events.push(clone({ ...e, itemId: e.itemId ?? null }));
  }

  createItem = async (input: { item: ReviewItemRecord; version: ReviewVersionRecord; events: NewReviewEvent[] }): Promise<ReviewItemState> => {
    if (this.#items.has(input.item.id)) throw new Error('review item exists');
    this.#items.set(input.item.id, clone(input.item));
    this.#versions.set(input.item.id, [clone(input.version)]);
    this.#append(input.events);
    return this.#state(input.item.id)!;
  };

  getItem = async (id: string): Promise<ReviewItemState | null> => {
    return this.#state(id);
  };

  listItems = async (filter: ReviewListFilter): Promise<ReviewItemRecord[]> => {
    const after = filter.after ?? null;
    return [...this.#items.values()]
      .filter((i) => (filter.reviewerUserId === undefined || i.reviewerUserId === filter.reviewerUserId) && (!filter.statuses || filter.statuses.includes(i.status)) && (filter.ticketKey === undefined || i.ticketKey === filter.ticketKey))
      .filter((i) => !after || i.updatedAt < after.updatedAt || (i.updatedAt.getTime() === after.updatedAt.getTime() && i.id < after.id))
      .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || (a.id < b.id ? 1 : -1))
      .slice(0, filter.limit)
      .map(clone);
  };

  countByStatus = async (reviewerUserId: string): Promise<Partial<Record<ReviewStatus, number>>> => {
    const out: Partial<Record<ReviewStatus, number>> = {};
    for (const i of this.#items.values()) if (i.reviewerUserId === reviewerUserId) out[i.status] = (out[i.status] ?? 0) + 1;
    return out;
  };

  transact = async <T>(itemId: string, rule: (state: ReviewItemState) => { plan: ReviewPlan; value: T } | ReviewRefusal): Promise<ReviewTransactResult<T>> => {
    const state = this.#state(itemId);
    if (!state) return { kind: 'missing' };
    const out = rule(state);
    if ('refused' in out) return { kind: 'refused', refusal: out };
    this.#apply(itemId, out.plan);
    return { kind: 'done', state: this.#state(itemId)!, value: out.value };
  };

  #apply(itemId: string, plan: ReviewPlan): void {
    const item = this.#items.get(itemId)!;
    const versions = this.#versions.get(itemId)!;
    if (plan.version) versions.push(clone(plan.version));
    if (plan.sendVersionId) {
      const v = versions.find((x) => x.id === plan.sendVersionId!.id);
      if (!v || v.sentAt !== null) throw new Error('a sent review version is immutable (MUT-2257)');
      v.sentAt = plan.sendVersionId.at;
    }
    if (plan.decision) this.#decisions.push(clone(plan.decision));
    if (plan.note) this.#notes.set(itemId, [...(this.#notes.get(itemId) ?? []), clone(plan.note)]);
    item.status = plan.status;
    item.updatedAt = plan.updatedAt;
    if (plan.closedAt !== undefined) item.closedAt = plan.closedAt;
    this.#append(plan.events);
  }

  appendEvents = async (events: NewReviewEvent[]): Promise<void> => {
    this.#append(events);
  };

  eventsOf = async (itemId: string): Promise<ReviewEventRecord[]> => {
    return this.#events.filter((e) => e.itemId === itemId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()).map(clone);
  };

  approvedSince = async (input: { since: Date; limit: number }): Promise<ApprovedReviewRow[]> => {
    const rows: ApprovedReviewRow[] = [];
    for (const d of [...this.#decisions].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      if (d.outcome !== 'approved' || d.createdAt < input.since) continue;
      const state = this.#state(d.itemId)!;
      const decision = state.decisions.find((x) => x.id === d.id)!;
      if (decision.withdrawnAt !== null) continue;
      rows.push({ item: state.item, version: state.versions.find((v) => v.id === d.versionId)!, decision });
      if (rows.length >= input.limit) break;
    }
    return rows;
  };

  reviewerAt = async (userId: string): Promise<Date | null> => {
    return this.#reviewers.get(userId) ?? null;
  };

  listReviewers = async (): Promise<Array<{ userId: string; reviewerAt: Date }>> => {
    return [...this.#reviewers].map(([userId, reviewerAt]) => ({ userId, reviewerAt })).sort((a, b) => a.reviewerAt.getTime() - b.reviewerAt.getTime());
  };

  setReviewer = async (input: { userId: string; at: Date | null; event: NewReviewEvent }): Promise<boolean> => {
    if (!this.#userExists(input.userId)) return false;
    if (input.at) {
      if (!this.#reviewers.has(input.userId)) this.#reviewers.set(input.userId, input.at);
    } else this.#reviewers.delete(input.userId);
    this.#append([input.event]);
    return true;
  };

  getProfile = async (userId: string): Promise<ReviewerProfileRecord | null> => {
    const p = this.#profiles.get(userId);
    return p ? clone(p) : null;
  };

  putProfile = async (input: { profile: ReviewerProfileRecord; event: NewReviewEvent }): Promise<ReviewerProfileRecord> => {
    this.#profiles.set(input.profile.userId, clone(input.profile));
    this.#append([input.event]);
    return clone(input.profile);
  };

  markSeen = async (input: { itemId: string; userId: string; at: Date }): Promise<void> => {
    const key = `${input.itemId}:${input.userId}`;
    const prev = this.#seen.get(key);
    if (!prev || prev < input.at) this.#seen.set(key, input.at);
  };

  seenAt = async (userId: string, itemIds: readonly string[]): Promise<Map<string, Date>> => {
    const out = new Map<string, Date>();
    for (const itemId of itemIds) {
      const at = this.#seen.get(`${itemId}:${userId}`);
      if (at) out.set(itemId, at);
    }
    return out;
  };

  lastNotice = async (reviewerUserId: string): Promise<ReviewEventRecord | null> => {
    let last: ReviewEventRecord | null = null;
    for (const e of this.#events) {
      if (e.action !== 'notice_sent' || (e.metadata as { reviewerUserId?: unknown } | null)?.reviewerUserId !== reviewerUserId) continue;
      if (!last || e.createdAt >= last.createdAt) last = e;
    }
    return last ? clone(last) : null;
  };
}
