import type { FakeApi } from './portalApi';

/** MUT-2545 (epic MUT-2445): the Quotes page, a quote's rounds and quotes not sent yet, as the server answers them, in memory. */
type Json = Record<string, unknown>;
export const DRAFT = 'dddd0000-0000-4000-8000-000000000001';
const reply = (json: unknown, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(json) });

export class QuotesStub {
  items: Json[] = [];
  /** Saved bodies, one draft at most. */
  draft: { version: number; body: Json } | null = null;
  rounds: Json[] = [];
  readonly saved: Json[] = [];

  async install(api: FakeApi): Promise<void> {
    await api.stub('**/v1/quotes', (route) => {
      const query = new URL(route.request().url()).searchParams;
      const state = query.get('state');
      const q = query.get('q');
      const drafts = this.draft ? [this.draftItem()] : [];
      const count = (s: string) => this.items.filter((i) => i.state === s).length;
      return route.fulfill(
        reply({
          items: this.items.filter((i) => (!state || i.state === state) && (!q || String(i.customerName).includes(q))),
          drafts: q || (state && state !== 'draft') ? [] : drafts,
          nextCursor: null,
          counts: { all: this.items.length + drafts.length, draft: drafts.length, with_customer: count('with_customer'), changes_asked: count('changes_asked'), confirmed: count('confirmed'), closed: count('closed') },
        }),
      );
    });
    await api.stub('**/v1/issued-documents/*/rounds', (route) => route.fulfill(reply({ state: 'changes_asked', latestId: this.rounds[0]?.id, items: this.rounds })));
    await api.stub('**/v1/quote-drafts', (route) => {
      const body = route.request().postDataJSON() as Json;
      this.saved.push(body);
      this.draft = { version: 1, body };
      return route.fulfill(reply({ ...this.draftItem(), body }, 201));
    });
    await api.stub(`**/v1/quote-drafts/${DRAFT}`, (route) => {
      const method = route.request().method();
      if (method === 'DELETE') {
        this.draft = null;
        return route.fulfill(reply({ deleted: true }));
      }
      if (method === 'PUT') {
        const sent = route.request().postDataJSON() as { version: number; body: Json };
        this.saved.push(sent.body);
        this.draft = { version: sent.version + 1, body: sent.body };
      }
      return route.fulfill(reply({ ...this.draftItem(), body: this.draft!.body }));
    });
  }

  private draftItem(): Json {
    const body = this.draft!.body as { customerId: string | null; lines: Array<{ description: string; unitPrice: string }> };
    return { id: DRAFT, customerId: body.customerId, customerName: null, title: body.lines[0]?.description ?? '', currency: 'ILS', amount: null, validUntil: null, replacesQuoteId: null, round: 1, version: this.draft!.version, updatedAt: '2026-12-24T09:00:00.000Z' };
  }
}
