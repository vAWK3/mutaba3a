import type { Route } from '@playwright/test';

/** MUT-2546: the three searches as the server answers them, in memory. Keeps what was asked. */
type Json = Record<string, unknown>;
export const searchItem = (id: string, profileId: string, profileName: string, over: Json = {}): Json => ({
  id, profileId, profileName, name: null, detail: null, number: null, amountMinor: null, currency: null, on: null, docType: null, round: null, direction: null, draft: false, balances: [], ...over,
});

export class SearchStub {
  /** By kind, of every business; `/v1/search` answers the asked profile's. */
  rows: Record<string, Json[]> = {};
  clients: Json[] = [];
  readonly asked: Json[] = [];

  async install(api: { stub(path: string, answer: (route: Route) => unknown): unknown }): Promise<void> {
    const matching = (q: string, profileId?: string) =>
      Object.entries(this.rows)
        .map(([kind, rows]) => ({ kind, items: rows.filter((row) => (!profileId || row.profileId === profileId) && JSON.stringify([row.name, row.detail, row.number]).toLowerCase().includes(q.toLowerCase())), more: false }))
        .filter((group) => group.items.length > 0);
    const serve = (path: string, answer: (q: string, headers: Record<string, string>) => Json) =>
      api.stub(path, (route) => {
        const body = route.request().postDataJSON() as { q: string };
        this.asked.push(body);
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(body.q, route.request().headers())) });
      });
    await serve('**/v1/search', (q, headers) => ({ groups: matching(q, headers['x-mutaba3a-profile']) }));
    await serve('**/v1/me/search', (q) => ({ groups: matching(q) }));
    await serve('**/v1/clients/search', (q) => ({
      clients: this.clients.filter((client) => String(client.name).toLowerCase().includes(q.toLowerCase())),
      documents: this.rows.documents ?? [],
      more: { clients: false, documents: false },
    }));
  }
}
