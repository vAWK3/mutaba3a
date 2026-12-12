import type { Page, Route } from '@playwright/test';
import { OFFICE_A, meBody, openSignedInPortal, type StubProfile } from './portal';

/**
 * MUT-1630 (epic MUT-1402): an in-memory API for To review: the list, the counts, confirm and route. A confirmed item
 * leaves the list; a route to the other direction becomes another record. Nothing reaches a real server.
 */

export const PROFILE = OFFICE_A;
export const REVIEW = `/p/${PROFILE}/review`;
const STAMP = '2026-12-03T09:00:00.000Z';
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const uuid = (n: number) => `${n}${n}${n}${n}${n}${n}${n}${n}-${n}${n}${n}${n}-4${n}${n}${n}-8${n}${n}${n}-${String(n).repeat(12)}`;

type Item = Record<string, unknown> & { id: string; direction: string; version: number; missing: string[] };

export const PARTIES = ['Al-Quds Stationery', 'Shufersal', 'Pharma Plus', 'Haddad Café'] as const;
export const CLAUDE_PARTY = 'Nablus Garage';
/** MUT-1799: the supplier whose credit note the `creditNote` option adds. */
export const CREDIT_PARTY = 'Alpha Print';
/** MUT-1365: the other profile that already holds the second receipt's file. */
export const ALSO_IN = { profileId: '00000000-0000-4000-8000-0000000000bb', profileName: 'Personal' } as const;

function receipt(n: number, party: string, over: Record<string, unknown> = {}): Item {
  return {
    id: `receipt:${uuid(n)}`, source: 'SCAN', kind: 'RECEIPT', direction: 'OUT', profileId: PROFILE,
    read: { party, amountMinor: String(1000 * n), currency: 'ILS', date: '2026-12-0' + n }, readState: 'READ', missing: [], alsoIn: null, rows: null,
    expiresOn: null, arrivedAt: STAMP, opens: { kind: 'RECEIPT', id: uuid(n) }, documentKind: null, version: 1, ...over,
  } as Item;
}

export interface Logged { method: string; path: string; body: Record<string, unknown> | null }

export class ReviewApi {
  readonly log: Logged[] = [];
  items: Item[] = [receipt(1, PARTIES[0]), receipt(2, PARTIES[1]), receipt(3, PARTIES[2]), receipt(4, PARTIES[3], { direction: 'UNKNOWN', missing: ['DIRECTION'], source: 'EMAIL' })];
  /** MUT-1648: `claude` adds an expense Claude logged (MCP capture): an unsorted entry that files from the drawer. */
  constructor(private readonly options: { off?: boolean; claude?: boolean; alsoIn?: boolean; creditNote?: boolean } = {}) {
    // MUT-1799: a supplier's credit note the reader recognised: its row opens, never confirms.
    if (options.creditNote) this.items.push(receipt(6, CREDIT_PARTY, { kind: 'CREDIT_NOTE', documentKind: 'CREDIT_NOTE', read: { party: CREDIT_PARTY, amountMinor: '23400', currency: 'ILS', date: '2026-12-03' } }));
    if (options.alsoIn) this.items[1] = { ...this.items[1]!, alsoIn: ALSO_IN } as Item;
    if (options.claude) {
      this.items.push({
        id: `entry:${uuid(5)}`, source: 'CLAUDE', kind: 'ENTRY', direction: 'OUT', profileId: PROFILE,
        read: { party: CLAUDE_PARTY, amountMinor: '18000', currency: 'ILS', date: '2026-12-05' }, readState: 'READ', missing: [], alsoIn: null, rows: null,
        expiresOn: null, arrivedAt: STAMP, opens: { kind: 'INBOX_ENTRY', id: uuid(5) }, documentKind: null, version: 1,
      } as Item);
    }
  }

  calls(method: string, path: RegExp) {
    return this.log.filter((c) => c.method === method && path.test(c.path));
  }

  async open(page: Page, path = REVIEW) {
    const profiles: StubProfile[] = [{ id: PROFILE, name: 'Nour Studio', type: 'BUSINESS', owned: true, writerOfRecord: null }];
    return openSignedInPortal(page, {
      profiles,
      path,
      handle: async (route, request, url) => {
        let body: Record<string, unknown> | null = null;
        try { body = request.postDataJSON() as Record<string, unknown> | null; } catch { body = null; }
        const method = request.method();
        if (url.pathname.startsWith('/v1/review') || url.pathname.startsWith('/v1/inbox') || url.pathname === '/v1/me') this.log.push({ method, path: url.pathname, body });
        if (method === 'GET' && url.pathname === '/v1/me') {
          const me = meBody(profiles, 'en');
          me.user.features = this.options.off ? [] : ['review_inbox'];
          await route.fulfill(json(me));
          return true;
        }
        const answer = this.answer(method, url, body);
        if (!answer) return false;
        await (route as Route).fulfill(answer);
        return true;
      },
    });
  }

  private counts() {
    const out = this.items.filter((i) => i.direction === 'OUT').length;
    return { total: this.items.length, unknownDirection: this.items.filter((i) => i.direction === 'UNKNOWN').length, byDirection: { IN: this.items.filter((i) => i.direction === 'IN').length, OUT: out } };
  }

  private answer(method: string, url: URL, body: Record<string, unknown> | null) {
    if (method === 'GET' && url.pathname === '/v1/review/counts') return json(this.counts());
    if (method === 'GET' && url.pathname === '/v1/review') {
      const want = url.searchParams.get('direction');
      return json({ items: this.items.filter((i) => !want || i.direction === want), nextCursor: null });
    }
    if (method === 'POST' && url.pathname === '/v1/review/confirm') {
      const ids = ((body?.items ?? []) as { id: string }[]).map((i) => i.id);
      this.items = this.items.filter((i) => !ids.includes(i.id));
      return json({ results: ids.map((id) => ({ id, status: 'confirmed', reason: null, entry: { kind: 'EXPENSE', id: uuid(9) } })), confirmed: ids.length });
    }
    const filed = url.pathname.match(/^\/v1\/inbox\/([^/]+)\/file-as-(expense|income)$/);
    if (method === 'POST' && filed) {
      this.items = this.items.filter((i) => (i.opens as { id: string }).id !== filed[1]);
      return json({ id: uuid(8) }, 201);
    }
    const kindEdit = url.pathname.match(/^\/v1\/receipts\/([^/]+)$/);
    if (method === 'PATCH' && kindEdit && typeof body?.documentKind === 'string') {
      const at = this.items.findIndex((i) => (i.opens as { id: string }).id === kindEdit[1]);
      const next = body.documentKind as string;
      const kind = next === 'CREDIT_NOTE' || next === 'BILL' || next === 'TAX_INVOICE' ? next : 'RECEIPT';
      this.items[at] = { ...this.items[at]!, kind, documentKind: next, version: (this.items[at]!.version as number) + 1 } as Item;
      return json({ id: kindEdit[1], documentKind: next });
    }
    const route = url.pathname.match(/^\/v1\/review\/(.+)\/route$/);
    if (method === 'POST' && route) {
      const id = decodeURIComponent(route[1]!);
      const at = this.items.findIndex((i) => i.id === id);
      const direction = (body?.direction as string | undefined) ?? 'OUT';
      const moved = { ...this.items[at]!, direction, missing: [], version: 2 } as Item;
      this.items[at] = moved;
      return json(moved);
    }
    if (method === 'GET' && /^\/v1\/receipts\/[^/]+$/.test(url.pathname)) return json({ id: url.pathname.split('/').pop(), filename: 'receipt.png', mimeType: 'image/png', reading: 'done', status: 'to_review' }, 404);
    if (method === 'GET' && url.pathname === '/v1/receipts/counts') return json({ toReview: 0, filed: 0 });
    return null;
  }
}
