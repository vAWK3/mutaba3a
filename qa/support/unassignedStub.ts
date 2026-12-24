import type { Page, Route } from '@playwright/test';

/** MUT-2547 (epic MUT-2445): Unassigned as the server answers it, in memory: a file that is assigned, moved or deleted leaves the list. */
const id = (n: number) => `ccc${n}0000-0000-4000-8000-00000000000${n}`;
const json = (body: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const ALL = { customer: true, supplier: true, addNew: true, move: true };
type Suggestion = { kind: string; id: string; name: string; reason: string; count: number | null; categoryId: null } | null;
const file = (n: number, filename: string, source: string, party: string | null, phone: string | null, suggestion: Suggestion) => ({
  id: `receipt:${id(n)}`, version: 1, filename, mimeType: 'image/jpeg', source, arrivedAt: `2026-12-2${n}T09:00:00.000Z`, opens: { kind: 'RECEIPT', id: id(n) }, readState: 'READ',
  read: { party, taxNumber: null, phone, number: null, amountMinor: String(60000 * n), currency: 'ILS', date: '2026-12-18' },
  suggestion, none: suggestion ? null : 'NO_MATCH', matches: [], can: ALL,
});

export class UnassignedStub {
  readonly sent: Array<{ action: string; body: Record<string, unknown> }> = [];
  /** The files whose month is closed: assigning them is refused. */
  constructor(private readonly closed: readonly string[] = []) {}
  files = [
    file(1, 'gulf-feed.jpg', 'EMAIL', null, '04-6123456', { kind: 'SUPPLIER', id: id(7), name: 'Gulf Feed', reason: 'PHONE', count: null, categoryId: null }),
    file(2, 'books.jpg', 'SCAN', 'N. Books Ltd', null, { kind: 'CUSTOMER', id: id(8), name: 'Nour Books', reason: 'TAX_NUMBER', count: null, categoryId: null }),
    file(3, 'photo.jpg', 'UPLOAD', null, null, null),
  ];

  async install(page: Page): Promise<void> {
    await page.route(/\/v1\/unassigned(\/\w+)?$/, (route) => this.answer(route));
  }

  private async answer(route: Route): Promise<void> {
    const action = new URL(route.request().url()).pathname.split('/')[3] ?? 'list';
    if (route.request().method() === 'GET') return route.fulfill(json(action === 'count' ? { total: this.files.length } : { total: this.files.length, items: this.files, profiles: [] }));
    const body = route.request().postDataJSON() as { items: Array<{ id: string; version: number }> };
    this.sent.push({ action, body });
    const results = body.items.map((item) => {
      const refused = action === 'assign' && this.closed.some((name) => this.files.some((f) => f.id === item.id && f.filename === name));
      return { id: item.id, status: refused ? 'refused' : action === 'assign' ? 'filed' : 'done', reason: refused ? 'REFUSED' : null, code: refused ? 'PERIOD_CLOSED' : null, missing: [], entry: null, version: item.version + 1 };
    });
    if (action !== 'mark') this.files = this.files.filter((f) => !results.some((r) => r.id === f.id && r.status !== 'refused'));
    return route.fulfill(json({ results, done: results.filter((r) => r.status !== 'refused').length }));
  }
}
