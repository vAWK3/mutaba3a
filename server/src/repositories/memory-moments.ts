import type { MomentAggregateRecord, MomentEventRecord, MomentsRepository, MomentSwitchChangeRecord, MomentSwitchRecord } from './ports.js';

const copy = (e: MomentEventRecord): MomentEventRecord => ({ ...e, at: new Date(e.at), meta: e.meta ? { ...e.meta } : null });

/** MUT-1224 (ADR-441): the moments ledger and switches in memory, one definition with the Postgres one. */
export class MemoryMoments implements MomentsRepository {
  readonly #events: MomentEventRecord[] = [];
  readonly #keys = new Set<string>();
  readonly #firstEligible = new Map<string, Map<string, Date>>();
  readonly #switches = new Map<string, MomentSwitchRecord>();
  readonly #changes: MomentSwitchChangeRecord[] = [];

  eventsOf: MomentsRepository['eventsOf'] = async (userId, since) =>
    this.#events
      .filter((e) => e.userId === userId && e.at.getTime() > since.getTime())
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map(copy);

  knownClientEventIds: MomentsRepository['knownClientEventIds'] = async (userId, ids) => new Set(ids.filter((id) => this.#keys.has(`${userId}\n${id}`)));

  record: MomentsRepository['record'] = async (events) => {
    const accepted: string[] = [];
    const duplicates: string[] = [];
    for (const event of events) {
      const key = `${event.userId}\n${event.clientEventId}`;
      if (this.#keys.has(key)) {
        duplicates.push(event.clientEventId);
        continue;
      }
      this.#keys.add(key);
      this.#events.push(copy(event));
      accepted.push(event.clientEventId);
    }
    return { accepted, duplicates };
  };

  firstEligibleOf: MomentsRepository['firstEligibleOf'] = async (userId) => Object.fromEntries([...(this.#firstEligible.get(userId) ?? new Map<string, Date>())].map(([id, at]) => [id, new Date(at)]));

  markFirstEligible: MomentsRepository['markFirstEligible'] = async (userId, momentIds, at) => {
    const mine = this.#firstEligible.get(userId) ?? new Map<string, Date>();
    for (const id of momentIds) if (!mine.has(id)) mine.set(id, new Date(at));
    this.#firstEligible.set(userId, mine);
  };

  switches: MomentsRepository['switches'] = async () => [...this.#switches.values()].map((s) => ({ ...s })).sort((a, b) => a.momentId.localeCompare(b.momentId));

  setSwitch: MomentsRepository['setSwitch'] = async ({ momentId, enabled, by, at }) => {
    const existing = this.#switches.get(momentId);
    // No row reads as on: turning on a moment that never had a row changes nothing.
    if ((existing?.enabled ?? true) === enabled && (existing || enabled)) return { switch: existing ? { ...existing } : { momentId, enabled, updatedBy: by, updatedAt: at }, changed: false };
    const row: MomentSwitchRecord = { momentId, enabled, updatedBy: by, updatedAt: at };
    this.#switches.set(momentId, row);
    this.#changes.push({ momentId, enabled, changedBy: by, at });
    return { switch: { ...row }, changed: true };
  };

  switchChanges: MomentsRepository['switchChanges'] = async (limit) => [...this.#changes].sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, limit).map((c) => ({ ...c }));

  countsSince: MomentsRepository['countsSince'] = async (since) => {
    const counts = new Map<string, { momentId: string; kind: MomentEventRecord['kind']; count: number }>();
    for (const e of this.#events) {
      if (e.at.getTime() <= since.getTime()) continue;
      const key = `${e.momentId}\n${e.kind}`;
      const row = counts.get(key) ?? { momentId: e.momentId, kind: e.kind, count: 0 };
      row.count += 1;
      counts.set(key, row);
    }
    return [...counts.values()].sort((a, b) => a.momentId.localeCompare(b.momentId) || a.kind.localeCompare(b.kind));
  };

  rowsSince: MomentsRepository['rowsSince'] = async (since, kinds) =>
    this.#events
      .filter((e) => e.at.getTime() > since.getTime() && kinds.includes(e.kind))
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map(copy);

  rowsOfUsers: MomentsRepository['rowsOfUsers'] = async (userIds, since) => {
    const wanted = new Set(userIds);
    return this.#events
      .filter((e) => wanted.has(e.userId) && e.at.getTime() > since.getTime())
      .sort((x, y) => x.at.getTime() - y.at.getTime())
      .map(copy);
  };

  aggregatesSince: MomentsRepository['aggregatesSince'] = async (since30, since90) => {
    const groups = new Map<string, { row: MomentAggregateRecord; people30: Set<string>; people90: Set<string> }>();
    for (const e of this.#events) {
      if (e.at.getTime() <= since90.getTime()) continue;
      const tag = e.kind === 'goal' ? String(e.meta?.['group'] ?? '') : e.kind === 'suppressed' ? String(e.meta?.['reason'] ?? '') : '';
      const key = `${e.momentId}\n${e.kind}\n${e.answer ?? ''}\n${e.answer === null ? 'null' : 'set'}\n${tag}`;
      const group = groups.get(key) ?? { row: { momentId: e.momentId, kind: e.kind, answer: e.answer, tag, events30: 0, people30: 0, events90: 0, people90: 0 }, people30: new Set<string>(), people90: new Set<string>() };
      group.row.events90 += 1;
      group.people90.add(e.userId);
      if (e.at.getTime() > since30.getTime()) {
        group.row.events30 += 1;
        group.people30.add(e.userId);
      }
      groups.set(key, group);
    }
    return [...groups.values()]
      .map(({ row, people30, people90 }) => ({ ...row, people30: people30.size, people90: people90.size }))
      .sort((a, b) => a.momentId.localeCompare(b.momentId) || a.kind.localeCompare(b.kind) || (a.answer ?? '').localeCompare(b.answer ?? '') || a.tag.localeCompare(b.tag));
  };

  prune: MomentsRepository['prune'] = async (before) => {
    let removed = 0;
    for (let i = this.#events.length - 1; i >= 0; i -= 1) {
      const e = this.#events[i]!;
      if (e.at.getTime() < before.getTime()) {
        this.#events.splice(i, 1);
        this.#keys.delete(`${e.userId}\n${e.clientEventId}`);
        removed += 1;
      }
    }
    return removed;
  };

  /** MUT-333 purge: the person's rows and stamps go; switches name no person. */
  forgetPerson(userId: string): void {
    for (let i = this.#events.length - 1; i >= 0; i -= 1) {
      const e = this.#events[i]!;
      if (e.userId === userId) {
        this.#events.splice(i, 1);
        this.#keys.delete(`${userId}\n${e.clientEventId}`);
      }
    }
    this.#firstEligible.delete(userId);
  }
}
