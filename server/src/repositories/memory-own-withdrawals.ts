import { randomUUID } from 'node:crypto';
import type { OwnWithdrawalRecord, OwnWithdrawalRepository, WithdrawalRange, WithdrawalSide } from './ports.js';

const newestFirst = (a: OwnWithdrawalRecord, b: OwnWithdrawalRecord): number =>
  a.occurredOn !== b.occurredOn ? (a.occurredOn < b.occurredOn ? 1 : -1) : b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1);
const within = (r: OwnWithdrawalRecord, range: WithdrawalRange) => (range.from === undefined || r.occurredOn >= range.from) && (range.to === undefined || r.occurredOn <= range.to);
const on = (r: OwnWithdrawalRecord, side: WithdrawalSide) => ('organizationId' in side ? r.organizationId === side.organizationId : r.personUserId === side.personUserId);

/** MUT-2452: one map, read from both sides; the signed-out portal's snapshot holds it. `assertOpen`: the business's month close (MUT-2531). */
export function memoryOwnWithdrawals(rows: Map<string, OwnWithdrawalRecord>, assertOpen: (organizationId: string, dates: ReadonlyArray<string | undefined>) => void): OwnWithdrawalRepository {
  const find = (side: WithdrawalSide, id: string) => {
    const r = rows.get(id);
    return r && on(r, side) ? r : null;
  };
  const list = (side: WithdrawalSide, range: WithdrawalRange) => [...rows.values()].filter((r) => on(r, side) && within(r, range)).sort(newestFirst).map((r) => ({ ...r }));
  return {
    listByBusiness: async (organizationId, range) => list({ organizationId }, range),
    listByPerson: async (personUserId, range) => list({ personUserId }, range),
    getById: async (side, id) => {
      const r = find(side, id);
      return r && { ...r };
    },
    create: async (input, at) => {
      assertOpen(input.organizationId, [input.occurredOn]);
      const record: OwnWithdrawalRecord = { ...input, id: input.id ?? randomUUID(), version: 1, createdAt: at, updatedAt: at };
      rows.set(record.id, record);
      return { ...record };
    },
    update: async (side, id, expectedVersion, patch, at) => {
      const r = find(side, id);
      if (!r) return { kind: 'not_found' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      assertOpen(r.organizationId, [r.occurredOn, patch.occurredOn]);
      const next = { ...r, ...patch, version: r.version + 1, updatedAt: at };
      rows.set(id, next);
      return { kind: 'updated', record: { ...next } };
    },
    remove: async (side, id, expectedVersion) => {
      const r = find(side, id);
      if (!r) return { kind: 'not_found' };
      if (r.version !== expectedVersion) return { kind: 'stale', record: { ...r } };
      assertOpen(r.organizationId, [r.occurredOn]);
      rows.delete(id);
      return { kind: 'removed' };
    },
  };
}
