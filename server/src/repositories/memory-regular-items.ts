import { randomUUID } from 'node:crypto';
import type { RegularItemRecord, RegularItemRepository, RegularMonthRecord } from './ports.js';

/** MUT-2462 (ADR-777): regular items in the store's own maps. */
export function memoryRegularItems(items: Map<string, RegularItemRecord>, dismissals: Map<string, { organizationId: string; key: string }>, answers: Map<string, RegularMonthRecord>): RegularItemRepository {
  const find = (organizationId: string, id: string) => {
    const item = items.get(id);
    return item?.organizationId === organizationId ? item : null;
  };
  const of = (organizationId: string) => [...items.values()].filter((i) => i.organizationId === organizationId);
  const setDismissed = (organizationId: string, key: string, dismissed: boolean) => {
    const id = `${organizationId}|${key}`;
    if (dismissed) dismissals.set(id, { organizationId, key });
    else dismissals.delete(id);
  };
  return {
    list: async (organizationId) => of(organizationId).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1)).map((i) => ({ ...i })),
    getById: async (organizationId, id) => {
      const item = find(organizationId, id);
      return item && { ...item };
    },
    create: async (organizationId, item, at) => {
      const there = item.suggestionKey === null ? undefined : of(organizationId).find((i) => i.suggestionKey === item.suggestionKey);
      if (there) return { kind: 'taken', record: { ...there } };
      const record: RegularItemRecord = { moneyKind: null, payDay: null, businessId: null, ...item, id: randomUUID(), organizationId, version: 1, createdAt: at, updatedAt: at };
      items.set(record.id, record);
      return { kind: 'created', record: { ...record } };
    },
    update: async (organizationId, id, expectedVersion, patch, at) => {
      const item = find(organizationId, id);
      if (!item) return { kind: 'not_found' };
      if (item.version !== expectedVersion) return { kind: 'stale', record: { ...item } };
      const next = { ...item, ...patch, version: item.version + 1, updatedAt: at };
      items.set(id, next);
      return { kind: 'updated', record: { ...next } };
    },
    remove: async (organizationId, id, expectedVersion) => {
      const item = find(organizationId, id);
      if (!item) return { kind: 'not_found' };
      if (item.version !== expectedVersion) return { kind: 'stale', record: { ...item } };
      items.delete(id);
      for (const a of [...answers.values()]) if (a.itemId === id) answers.delete(a.id);
      if (item.suggestionKey !== null) setDismissed(organizationId, item.suggestionKey, true);
      return { kind: 'removed' };
    },
    dismissed: async (organizationId) => [...dismissals.values()].filter((d) => d.organizationId === organizationId).map((d) => d.key).sort(),
    setDismissed: async (organizationId, key, dismissed) => setDismissed(organizationId, key, dismissed),
    months: async (organizationId) => [...answers.values()].filter((a) => a.organizationId === organizationId).sort((a, b) => (a.month < b.month ? -1 : a.month > b.month ? 1 : a.id < b.id ? -1 : 1)).map((a) => ({ ...a })),
    claimMonth: async (organizationId, itemId, month, state, at) => {
      if (!find(organizationId, itemId)) return null;
      const there = [...answers.values()].find((a) => a.itemId === itemId && a.month === month);
      if (there) return { kind: 'held', record: { ...there } };
      const record: RegularMonthRecord = { id: randomUUID(), organizationId, itemId, month, state, paymentId: null, withdrawalId: null, madeMoney: false, createdAt: at };
      answers.set(record.id, record);
      return { kind: 'claimed', record: { ...record } };
    },
    settleMonth: async (organizationId, id, money) => {
      const row = answers.get(id);
      if (row?.organizationId === organizationId) answers.set(id, { ...row, ...money });
    },
    removeMonth: async (organizationId, id) => {
      if (answers.get(id)?.organizationId === organizationId) answers.delete(id);
    },
  };
}
