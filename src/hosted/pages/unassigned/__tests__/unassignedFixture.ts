import type { Schemas } from '../../../api/client';
import type { UnassignedFile } from '../../../data/unassignedQueries';

/** `GET /v1/unassigned` as the server sends it: typed from the API, every field present. */
export const FILE_ID = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
export function file(n: number, over: Partial<UnassignedFile> = {}): UnassignedFile {
  return {
    id: `receipt:${FILE_ID(n)}`,
    version: 1,
    filename: `file-${n}.jpg`,
    mimeType: 'image/jpeg',
    source: 'SCAN',
    arrivedAt: '2026-12-20T09:00:00.000Z',
    opens: { kind: 'RECEIPT', id: FILE_ID(n) },
    readState: 'READ',
    read: { party: null, taxNumber: null, phone: null, number: null, amountMinor: '240000', currency: 'ILS', date: '2026-12-18' },
    suggestion: null,
    none: 'NO_MATCH',
    matches: [],
    can: { customer: true, supplier: true, addNew: true, move: true },
    ...over,
  };
}
export const suggests = (kind: 'CUSTOMER' | 'SUPPLIER' | 'BUSINESS', id: string, name: string, reason: NonNullable<UnassignedFile['suggestion']>['reason'], count: number | null = null): Partial<UnassignedFile> => ({
  suggestion: { kind, id, name, reason, count, categoryId: null },
  none: null,
});
export const listOf = (items: UnassignedFile[], profiles: Schemas['UnassignedList']['profiles'] = [], total = items.length): Schemas['UnassignedList'] => ({ total, items, profiles });
export const answer = (ids: string[], over: Partial<Schemas['UnassignedResult']> = {}): Schemas['UnassignedResults'] => ({
  results: ids.map((id) => ({ id, status: 'filed', reason: null, code: null, missing: [], entry: null, version: null, ...over })),
  done: ids.length,
});
