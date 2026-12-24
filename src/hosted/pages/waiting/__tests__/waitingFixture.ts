import type { Waiting, WaitingGroup, WaitingItem, WaitingSource } from '../../../data/waitingQueries';

/** `GET /v1/waiting` as the server sends it: typed from the API, every field present. */
export function item(source: WaitingSource, id: string, over: Partial<WaitingItem> = {}): WaitingItem {
  return { id: `${source}:${id}`, action: 'OPEN', opens: { kind: 'BILL', id }, party: null, number: null, amountMinor: null, currency: null as unknown as WaitingItem['currency'], dueOn: null, at: null, note: null, count: null, period: null, client: null, ...over };
}
export const group = (source: WaitingSource, filter: WaitingGroup['filter'], items: WaitingItem[], count = items.length): WaitingGroup => ({ source, filter, count, items });
export const waiting = (groups: WaitingGroup[], failed: Waiting['failed'] = []): Waiting => ({ status: failed.length > 0 ? 'partial' : 'ok', failed, total: groups.reduce((n, g) => n + g.count, 0), groups, generatedAt: '2026-12-24T08:00:00.000Z' });
