/**
 * MUT-2542 (epic MUT-2445): `GET /v1/waiting` and `GET /v1/clients/waiting` as the server answers them: every field of an
 * item present, a group's count beside its rows, and the total over the groups.
 */
export interface StubWaitingItem {
  id: string;
  action: string;
  opens: { kind: string; id: string; params?: Record<string, string> };
  party: string | null;
  number: string | null;
  amountMinor: string | null;
  currency: string | null;
  dueOn: string | null;
  at: string | null;
  note: string | null;
  count: number | null;
  period: { key: string; kind: string; year: number; firstMonth: number; lastMonth: number } | null;
  client: { profileId: string; name: string } | null;
}
export interface StubWaitingGroup { source: string; filter: string; items: StubWaitingItem[]; count?: number }

export const waitingItem = (source: string, id: string, over: Partial<StubWaitingItem> & Pick<StubWaitingItem, 'action' | 'opens'>): StubWaitingItem => ({
  id: `${source}:${id}`, party: null, number: null, amountMinor: null, currency: null, dueOn: null, at: null, note: null, count: null, period: null, client: null, ...over,
});

export function waitingBody(groups: StubWaitingGroup[]) {
  const counted = groups.map((g) => ({ source: g.source, filter: g.filter, count: g.count ?? g.items.length, items: g.items }));
  return { status: 'ok', failed: [], total: counted.reduce((n, g) => n + g.count, 0), groups: counted, generatedAt: new Date().toISOString() };
}
