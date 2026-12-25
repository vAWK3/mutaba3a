import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import type { LedgerStore, QuoteAcceptanceRecord } from '../ports.js';
import { MemoryLedgerStore } from '../memory.js';
import { PrismaLedgerStore } from '../prisma.js';
import { at, quoteWorld, unique } from './quote-store-world.js';

/**
 * MUT-2545 (ADR-764): a quote's rounds, what its customer asked to change, the quotes page and the unsent quotes, on both
 * stores; on Postgres also the races between a new round and everything that ends the round it replaces, in both orders.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const TODAY = '2026-12-14';
type World = Awaited<ReturnType<typeof quoteWorld>>;

const yes = (w: World, quoteId: string, over: Partial<QuoteAcceptanceRecord> = {}): QuoteAcceptanceRecord => ({ quoteId, organizationId: w.org.id, source: 'CUSTOMER', name: 'Rana', acceptedAt: at(50), acceptedOn: TODAY, contentHash: 'a'.repeat(64), uaFamily: 'other', linkId: null, recordedByUserId: null, ...over });
const ask = (w: World, quoteId: string, note = 'Lower the price') => ({ id: randomUUID(), organizationId: w.org.id, quoteId, note, linkId: null, createdAt: at(60) });
const cancel = (store: LedgerStore, w: World, quoteId: string) => store.issuing.cancelPaymentRequest(w.org.id, quoteId, { reason: null, requestKey: `cx-${unique()}`, userId: w.userId }, at(100));
const place = async (store: LedgerStore, w: World, filter: object = {}) => (await store.issuing.quotePlace(w.org.id, { today: TODAY, ...filter }, { limit: 50, cursor: null })).items.map((d) => d.id);

function describeRounds(name: string, makeStore: () => Promise<LedgerStore>) {
  describe(`${name} LedgerStore quote rounds (MUT-2545)`, () => {
    it('a new round names the one before it; both keep what was sent, and the chain reads oldest first from any of them', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const first = await w.issued({ amount: 5_600 });
      const second = await w.issued({ amount: 5_000, replacesQuoteId: first.id });
      const third = await w.issued({ amount: 4_800, replacesQuoteId: second.id });
      expect(first).toMatchObject({ quoteReplacesId: null, quoteRootId: null, quoteRound: null });
      expect(second).toMatchObject({ quoteReplacesId: first.id, quoteRootId: first.id, quoteRound: 2 });
      expect(third).toMatchObject({ quoteReplacesId: second.id, quoteRootId: first.id, quoteRound: 3 });
      expect(await store.issuing.getById(w.org.id, first.id)).toEqual(first);
      const alone = await w.issued();
      const chains = await store.issuing.quoteRoundsOf(w.org.id, [second.id, alone.id, randomUUID()]);
      expect(chains.get(second.id)!.map((r) => [r.id, r.round, r.grossMinor])).toEqual([[first.id, 1, 560_000n], [second.id, 2, 500_000n], [third.id, 3, 480_000n]]);
      expect(chains.get(alone.id)!.map((r) => [r.id, r.round])).toEqual([[alone.id, 1]]);
      expect(chains.size).toBe(2);
    });

    it('refuses a round on a quote already replaced, accepted, invoiced, closed, for someone else or in another currency; no number is taken', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const refusedFor = async (quoteId: string, over: object = {}) => w.issue({ replacesQuoteId: quoteId, ...over });
      const replaced = await w.issued();
      await w.issued({ replacesQuoteId: replaced.id });
      expect(await refusedFor(replaced.id)).toEqual({ kind: 'round_refused', reason: 'QUOTE_REPLACED' });
      const accepted = await w.issued();
      expect((await store.quoteLinks.accept(yes(w, accepted.id, { source: 'OWNER' }))).kind).toBe('created');
      expect(await refusedFor(accepted.id)).toEqual({ kind: 'round_refused', reason: 'QUOTE_ACCEPTED' });
      const partly = await w.issued();
      const bill = await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(partly.id) });
      expect(await refusedFor(partly.id)).toEqual({ kind: 'round_refused', reason: 'QUOTE_INVOICED' });
      const closed = await w.issued();
      await cancel(store, w, closed.id);
      expect(await refusedFor(closed.id)).toEqual({ kind: 'round_refused', reason: 'QUOTE_CANCELLED' });
      const open = await w.issued();
      const other = await store.customers.create({ organizationId: w.org.id, name: 'Other', email: null, phone: null, notes: null }, at(1));
      expect(await refusedFor(open.id, { customerId: other.id })).toEqual({ kind: 'round_refused', reason: 'ROUND_CUSTOMER' });
      expect(await refusedFor(open.id, { currency: 'USD' })).toEqual({ kind: 'round_refused', reason: 'ROUND_CURRENCY' });
      expect(await refusedFor(randomUUID())).toEqual({ kind: 'round_refused', reason: 'QUOTE_NOT_FOUND' });
      expect(await refusedFor(bill.id)).toEqual({ kind: 'round_refused', reason: 'QUOTE_NOT_FOUND' });
      // The owner's own mark can be taken back; then a round goes out, with the next number.
      expect(await store.quoteLinks.removeOwnerAcceptance(w.org.id, accepted.id)).toBe(true);
      expect((await w.issued({ replacesQuoteId: accepted.id })).number).toBe(open.number + 1);
    });

    it('a replaced round is not accepted, asked about, invoiced or closed; the latest is', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const first = await w.issued();
      const second = await w.issued({ replacesQuoteId: first.id });
      expect(await store.quoteLinks.accept(yes(w, first.id))).toEqual({ kind: 'refused', reason: 'QUOTE_REPLACED' });
      expect(await store.quoteLinks.requestChanges(ask(w, first.id))).toEqual({ kind: 'refused', reason: 'QUOTE_REPLACED' });
      expect(await w.issue({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(first.id) })).toEqual({ kind: 'quote_refused', reason: 'QUOTE_REPLACED' });
      expect(await cancel(store, w, first.id)).toEqual({ kind: 'quote_replaced' });
      expect((await store.quoteLinks.accept(yes(w, second.id))).kind).toBe('created');
      expect((await store.quoteLinks.accept(yes(w, second.id, { name: 'Someone else' })))).toMatchObject({ kind: 'existing', acceptance: { name: 'Rana' } });
      const closed = await w.issued();
      await cancel(store, w, closed.id);
      expect(await store.quoteLinks.accept(yes(w, closed.id))).toEqual({ kind: 'refused', reason: 'QUOTE_CANCELLED' });
    });

    it('keeps the order of requests that arrive in the same millisecond, whatever their ids', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const ids = [randomUUID(), randomUUID(), randomUUID()].sort().reverse();
      for (const [i, id] of ids.entries()) await store.quoteLinks.requestChanges({ ...ask(w, quote.id, `note ${i}`), id });
      expect((await store.quoteLinks.changeRequestsOf(w.org.id, [quote.id])).get(quote.id)!.map((r) => r.id)).toEqual(ids);
    });

    it('keeps what the customer asked, oldest first: the same words once, five a round, none after a yes', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const quote = await w.issued();
      expect((await store.quoteLinks.requestChanges(ask(w, quote.id, 'note 0'))).kind).toBe('created');
      expect((await store.quoteLinks.requestChanges(ask(w, quote.id, 'note 0'))).kind).toBe('existing');
      for (const n of [1, 2, 3, 4]) expect((await store.quoteLinks.requestChanges({ ...ask(w, quote.id, `note ${n}`), createdAt: at(60 + n) })).kind).toBe('created');
      expect(await store.quoteLinks.requestChanges(ask(w, quote.id, 'note 5'))).toEqual({ kind: 'refused', reason: 'TOO_MANY_REQUESTS' });
      expect((await store.quoteLinks.changeRequestsOf(w.org.id, [quote.id])).get(quote.id)!.map((r) => r.note)).toEqual(['note 0', 'note 1', 'note 2', 'note 3', 'note 4']);
      const agreed = await w.issued();
      await store.quoteLinks.accept(yes(w, agreed.id));
      expect(await store.quoteLinks.requestChanges(ask(w, agreed.id))).toEqual({ kind: 'refused', reason: 'QUOTE_ACCEPTED' });
      const partly = await w.issued();
      await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(partly.id) });
      expect(await store.quoteLinks.requestChanges(ask(w, partly.id))).toEqual({ kind: 'refused', reason: 'QUOTE_INVOICED' });
      expect((await store.quoteLinks.changeRequestsOf(w.org.id, [agreed.id])).size).toBe(0);
    });

    it('one live link follows the chain: found from any round, all turned off together', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const first = await w.issued();
      const second = await w.issued({ replacesQuoteId: first.id });
      const ids = [first.id, second.id];
      const make = (quoteId: string, ms: number) => store.quoteLinks.create({ id: randomUUID(), organizationId: w.org.id, quoteId, tokenDigest: `${unique()}${unique()}`, createdByUserId: w.userId, at: at(ms) });
      const old = await make(first.id, 1);
      expect((await store.quoteLinks.findLive(w.org.id, ids))!.id).toBe(old.link.id);
      const newer = await make(second.id, 2);
      expect((await store.quoteLinks.findLive(w.org.id, ids))!.id).toBe(newer.link.id);
      expect(await store.quoteLinks.revokeLive({ organizationId: w.org.id, quoteIds: ids, at: at(3) })).toBe(2);
      expect(await store.quoteLinks.revokeLive({ organizationId: w.org.id, quoteIds: ids, at: at(4) })).toBe(0);
      expect(await store.quoteLinks.findLive(w.org.id, ids)).toBeNull();
    });

    it('the page has one row per chain in its state; counts and filters cover the whole list', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const sent = await w.issued({ amount: 100 });
      const r1 = await w.issued({ amount: 200 });
      const asked = await w.issued({ amount: 210, replacesQuoteId: r1.id, customerOrderRef: 'PO-77' });
      await store.quoteLinks.requestChanges(ask(w, asked.id));
      const agreed = await w.issued({ amount: 300 });
      await store.quoteLinks.accept(yes(w, agreed.id));
      const partly = await w.issued({ amount: 10_000 });
      await w.issued({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(partly.id) });
      const invoiced = await w.issued({ amount: 400 });
      await w.issued({ docType: 'PAYMENT_REQUEST', amount: 400, fromQuote: w.share(invoiced.id, { mode: 'FULL', percentBasisPoints: null }) });
      const cancelled = await w.issued({ amount: 500 });
      await cancel(store, w, cancelled.id);
      const expired = await w.issued({ amount: 600, validUntil: '2026-12-14' });
      // Past its date, asked or accepted still wins over expired.
      const lateYes = await w.issued({ amount: 700, validUntil: '2026-12-14' });
      await store.quoteLinks.accept(yes(w, lateYes.id));
      const tomorrow = { today: '2026-12-15' };
      expect(await place(store, w)).toEqual([lateYes, expired, cancelled, invoiced, partly, agreed, asked, sent].map((d) => d.id));
      expect(await store.issuing.quotePlaceCounts(w.org.id, { today: TODAY })).toEqual({ with_customer: 2, changes_asked: 1, confirmed: 3, closed: 2 });
      expect(await store.issuing.quotePlaceCounts(w.org.id, tomorrow)).toEqual({ with_customer: 1, changes_asked: 1, confirmed: 3, closed: 3 });
      expect(await place(store, w, { ...tomorrow, state: 'closed' })).toEqual([expired.id, cancelled.id, invoiced.id]);
      expect(await place(store, w, { ...tomorrow, state: 'confirmed' })).toEqual([lateYes.id, partly.id, agreed.id]);
      expect(await place(store, w, { state: 'changes_asked' })).toEqual([asked.id]);
      // Any round's number finds the chain, by its latest round; the replaced round is never a row.
      expect(await place(store, w, { q: `QT-${String(r1.number).padStart(4, '0')}` })).toEqual([asked.id]);
      expect(await place(store, w, { q: 'po-77' })).toEqual([asked.id]);
      expect(await place(store, w, { q: 'job', state: 'with_customer' })).toEqual([expired.id, sent.id]);
      expect(await place(store, w, { q: 'acme', validTo: '2026-12-31' })).toEqual([lateYes.id, expired.id]);
      expect(await place(store, w, { validFrom: '2027-01-01', state: 'with_customer' })).toEqual([sent.id]);
      expect(await place(store, w, { from: '2026-12-15' })).toEqual([]);
      expect(await place(store, w, { customerId: randomUUID() })).toEqual([]);
      expect(await store.issuing.quotePlaceCounts(w.org.id, { today: TODAY, q: '%' })).toEqual({ with_customer: 0, changes_asked: 0, confirmed: 0, closed: 0 });
      const page1 = await store.issuing.quotePlace(w.org.id, { today: TODAY }, { limit: 5, cursor: null });
      const page2 = await store.issuing.quotePlace(w.org.id, { today: TODAY }, { limit: 5, cursor: page1.nextCursor });
      expect([...page1.items, ...page2.items].map((d) => d.id)).toEqual(await place(store, w));
      expect(page2.nextCursor).toBeNull();
    });

    it('an unsent quote is saved, changed on the version it was read at, and removed', async () => {
      const store = await makeStore();
      const w = await quoteWorld(store);
      const body = { lines: [{ description: 'Site' }] };
      const made = await store.quoteDrafts.create({ id: randomUUID(), organizationId: w.org.id, customerId: w.customerId, replacesQuoteId: null, currency: 'ILS', title: 'Site', grossMinor: 100n, validUntil: '2027-01-13', body, createdByUserId: w.userId, createdAt: at(1) });
      expect(made).toMatchObject({ version: 1, updatedAt: at(1), body });
      const patch = { customerId: null, replacesQuoteId: null, currency: 'USD', title: '', grossMinor: null, validUntil: null, body: {} };
      expect(await store.quoteDrafts.update(w.org.id, made.id, patch, at(2), 1)).toMatchObject({ kind: 'updated', draft: { ...patch, version: 2, updatedAt: at(2), createdAt: at(1) } });
      expect(await store.quoteDrafts.update(w.org.id, made.id, patch, at(3), 1)).toMatchObject({ kind: 'version_mismatch', draft: { version: 2 } });
      expect((await store.quoteDrafts.list(w.org.id)).map((d) => d.id)).toEqual([made.id]);
      expect(await store.quoteDrafts.remove(w.org.id, made.id)).toBe(true);
      expect(await store.quoteDrafts.remove(w.org.id, made.id)).toBe(false);
      expect(await store.quoteDrafts.get(w.org.id, made.id)).toBeNull();
      expect(await store.quoteDrafts.update(w.org.id, made.id, patch, at(4), 2)).toEqual({ kind: 'not_found' });
    });
  });
}

describeRounds('Memory', async () => new MemoryLedgerStore());

if (!url) {
  describe.skip('Prisma quote rounds (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const raw = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await store.disconnect();
    await raw.$disconnect();
  });
  describeRounds('Prisma', async () => store);

  describe('Postgres: a new round against what ends the old one (MUT-2545)', () => {
    /** Holds the quote's row lock while both contenders queue on it, `first` before `second`, then lets go. */
    async function inOrder<A, B>(quoteId: string, first: () => Promise<A>, second: () => Promise<B>): Promise<[A, B]> {
      const waiting = async (n: number) => {
        for (let i = 0; i < 200; i += 1) {
          const [row] = await raw.$queryRaw<Array<{ n: number }>>`SELECT COUNT(*)::int AS n FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND a.datname = current_database() AND a.query LIKE '%issued_documents%FOR UPDATE%'`;
          if (row!.n >= n) return;
          await new Promise((r) => setTimeout(r, 10));
        }
        throw new Error(`never saw ${n} waiting on the quote's lock`);
      };
      let results!: [Promise<A>, Promise<B>];
      await raw.$transaction(
        async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "issued_documents" WHERE "id" = ${quoteId}::uuid FOR UPDATE`;
          const a = first();
          await waiting(1);
          const b = second();
          await waiting(2);
          results = [a, b];
        },
        { timeout: 15_000 },
      );
      return Promise.all(results);
    }

    it('the acceptance first: it stands and the round is refused; nothing is numbered', async () => {
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const [accepted, round] = await inOrder(quote.id, () => store.quoteLinks.accept(yes(w, quote.id)), () => w.issue({ replacesQuoteId: quote.id }));
      expect(accepted.kind).toBe('created');
      expect(round).toEqual({ kind: 'round_refused', reason: 'QUOTE_ACCEPTED' });
      expect(await raw.issuedDocument.count({ where: { organizationId: w.org.id } })).toBe(1);
      expect((await w.issued()).number).toBe(quote.number + 1);
    });

    it('the round first: it goes out and the old one is not accepted', async () => {
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const [round, accepted] = await inOrder(quote.id, () => w.issue({ replacesQuoteId: quote.id }), () => store.quoteLinks.accept(yes(w, quote.id)));
      expect(round.kind).toBe('issued');
      expect(accepted).toEqual({ kind: 'refused', reason: 'QUOTE_REPLACED' });
      expect(await raw.quoteAcceptance.count({ where: { organizationId: w.org.id } })).toBe(0);
    });

    it('a round against an invoice and against closing, each order: one wins', async () => {
      const w = await quoteWorld(store);
      const bill = (id: string) => w.issue({ docType: 'PAYMENT_REQUEST', amount: 6_000, fromQuote: w.share(id) });
      const a = await w.issued();
      expect(await inOrder(a.id, () => bill(a.id), () => w.issue({ replacesQuoteId: a.id }))).toMatchObject([{ kind: 'issued' }, { kind: 'round_refused', reason: 'QUOTE_INVOICED' }]);
      const b = await w.issued();
      expect(await inOrder(b.id, () => w.issue({ replacesQuoteId: b.id }), () => bill(b.id))).toMatchObject([{ kind: 'issued' }, { kind: 'quote_refused', reason: 'QUOTE_REPLACED' }]);
      const c = await w.issued();
      expect(await inOrder(c.id, () => cancel(store, w, c.id), () => w.issue({ replacesQuoteId: c.id }))).toMatchObject([{ kind: 'cancelled' }, { kind: 'round_refused', reason: 'QUOTE_CANCELLED' }]);
      const d = await w.issued();
      expect(await inOrder(d.id, () => w.issue({ replacesQuoteId: d.id }), () => cancel(store, w, d.id))).toMatchObject([{ kind: 'issued' }, { kind: 'quote_replaced' }]);
    });

    it('two new rounds at once: one goes out', async () => {
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const both = await Promise.all([0, 1].map(() => w.issue({ replacesQuoteId: quote.id })));
      expect(both.map((r) => r.kind).sort()).toEqual(['issued', 'round_refused']);
      expect((await store.issuing.quoteRoundsOf(w.org.id, [quote.id])).get(quote.id)).toHaveLength(2);
    });

    it('two acceptances at once record one; a yes against a request for changes keeps both facts in order', async () => {
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const both = await Promise.all([0, 1].map((n) => store.quoteLinks.accept(yes(w, quote.id, { name: `Name ${n}` }))));
      expect(both.map((r) => r.kind).sort()).toEqual(['created', 'existing']);
      const next = await w.issued();
      const [, late] = await inOrder(next.id, () => store.quoteLinks.accept(yes(w, next.id)), () => store.quoteLinks.requestChanges(ask(w, next.id)));
      expect(late).toEqual({ kind: 'refused', reason: 'QUOTE_ACCEPTED' });
    });

    it('the chain is insert-only and whole, and a quote is replaced once whatever writes it', async () => {
      const w = await quoteWorld(store);
      const quote = await w.issued();
      const round = await w.issued({ replacesQuoteId: quote.id });
      await expect(raw.$executeRaw`UPDATE "issued_documents" SET "quoteRound" = 5 WHERE "id" = ${round.id}::uuid`).rejects.toThrow();
      const insert = (docType: string, replaces: string | null, root: string | null, n: number | null) =>
        raw.$executeRaw`INSERT INTO "issued_documents" ("id","organizationId","docType","number","documentDate","currency","subtotalMinor","discountMinor","netMinor","vatRateBasisPoints","vatMinor","grossMinor","pricesIncludeVat","issuer","customer","language","style","ink","coreVersion","createdByUserId","requestKey","validUntil","quoteReplacesId","quoteRootId","quoteRound")
        VALUES (gen_random_uuid(), ${w.org.id}::uuid, ${docType}::"IssuedDocType", 900 + floor(random() * 99999)::int, '2026-12-14', 'ILS', 1, 0, 1, 0, 0, 1, false, '{}', '{}', 'he', 'PROFESSIONAL', 'BLACK', '1.0.0', ${w.userId}::uuid, ${`chk-${unique()}`}, ${docType === 'QUOTE' ? '2027-01-13' : null}, ${replaces}::uuid, ${root}::uuid, ${n}::int)`;
      await expect(insert('QUOTE', quote.id, quote.id, 2)).rejects.toThrow(/quoteReplacesId/);
      await expect(insert('TAX_INVOICE', round.id, quote.id, 3)).rejects.toThrow(/quote_round/);
      await expect(insert('QUOTE', round.id, null, 3)).rejects.toThrow(/quote_round/);
      await expect(insert('QUOTE', round.id, quote.id, 1)).rejects.toThrow(/quote_round/);
    });
  });
}
