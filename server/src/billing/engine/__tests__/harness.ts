import { addDays, startOfDay } from '../contract/calendar.js';
import type { App } from '../contract/catalog.schema.js';
import type { JurisdictionTable } from '../contract/jurisdictions.js';
import type { EngineAdapter } from '../contract/__tests__/conformance.js';
import { NO_BILLING_TAXES } from '../../jurisdictions/index.js';
import { SUITE_CATALOG } from '../catalog.js';
import { BillHeld, type Bill, type Collected, type Collector, type SavedCard } from '../collector.js';
import { Ledger, type OrgState } from '../ledger.js';
import { engineRoutes } from '../routes.js';
import { BillingEngine, type FactsReader } from '../service.js';
import { engineTaxes } from '../start.js';
import { MemoryEngineStore, type EngineStore } from '../store.js';

export const TOKEN = 'engine-door-key-for-tests';
export const OPERATOR = 'engine-operator-key-for-tests';
export const noon = (day: string) => new Date(startOfDay(day).getTime() + 12 * 3_600_000);

/** Stripe's stand-in. It remembers every payment by id, as Stripe does by idempotency key: asked twice, it takes the money once. */
export class FakeCollector implements Collector {
  readonly declining = new Set<string>();
  /** By customer, the only bills their card pays. */
  readonly only = new Map<string, readonly string[]>();
  /** The bill a payment is for. */
  documentOf: (paymentId: string) => Promise<string | undefined> = async () => undefined;
  readonly results = new Map<string, Collected>();
  readonly bills: Bill[] = [];
  /** Thrown instead of an answer: before the card is asked, or after it was. */
  failBefore: Error | null = null;
  failAfter: Error | null = null;
  /** Under it nothing is charged and it is owed, as Stripe does. */
  minimum = 0;
  readonly owed = new Map<string, number>();
  /** Something else that happens while the card is asked. */
  during: (() => void) | null = null;
  readonly charged: number[] = [];
  readonly pages = new Map<string, SavedCard>();
  async customer(accountId: string) { return `cus_${accountId}`; }
  async collect(bill: Bill): Promise<Collected> {
    if (this.failBefore) throw this.failBefore;
    let r = this.results.get(bill.id);
    if (!r) {
      const only = this.only.get(bill.customer);
      r = this.declining.has(bill.customer) || (only && !only.includes((await this.documentOf(bill.id)) ?? '')) ? { paid: false } : this.take(bill);
      this.results.set(bill.id, r);
      this.bills.push(bill);
    }
    if (this.failAfter) throw this.failAfter;
    return r;
  }
  private take(bill: Bill): Collected {
    this.during?.();
    const before = this.owed.get(bill.customer) ?? 0, asked = bill.totalMinor + before;
    if (before > bill.carriedMinor) throw new BillHeld('the balance');
    const small = asked < this.minimum;
    this.owed.set(bill.customer, small ? asked : 0);
    if (!small) this.charged.push(asked);
    return { paid: true, stripeInvoiceId: `in_${bill.id}`, ...(small ? { carriedMinor: 0, leftMinor: asked } : { carriedMinor: before, leftMinor: 0 }) };
  }
  async cardPage(o: { accountId: string }) { return { url: `https://checkout.example.test/${o.accountId}`, expiresAt: '2027-01-01T00:00:00.000Z' }; }
  async savedCard(sessionId: string) { return this.pages.get(sessionId) ?? null; }
  async invoiceFile(id: string) { return `https://files.example.test/${id}.pdf`; }
}
export const CARD = { brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030 };

/** MUT-2740: the contract's suite expects Israel's 18%, so its tax is on unless a test gives other rates. */
export function harness(start: string, o: { store?: EngineStore; newOrg?: () => string; vat?: Record<string, number>; paymentsOpen?: boolean; jurisdictions?: JurisdictionTable; catalog?: typeof SUITE_CATALOG } = {}) {
  let now = noon(start);
  let n = 0;
  const people = new Map<string, { uid: string; email: string }>();
  const covered = new Map<string, OrgState['covered']>();
  /** People with a plan of their own, and what others were given. */
  const paying = new Set<string>();
  const given = new Map<string, { uid: string; app: App; plan: string; until?: string; orgIds: string[] }>();
  const store = o.store ?? new MemoryEngineStore();
  const collector = new FakeCollector();
  collector.documentOf = async (id) => (await store.payment(id))?.documentId ?? undefined;
  const errors: unknown[] = [];
  const logger = { info: () => undefined, warn: () => undefined, error: (...a: unknown[]) => { errors.push(a); } } as never;
  const facts: FactsReader = {
    of: async (ids: readonly string[]) => new Map(ids.map((id) => [id, {
      covered: covered.get(id) ?? [], granted: [],
      given: [...given].filter(([, g]) => g.orgIds.includes(id)).map(([grantRef, { orgIds: _, ...g }]) => ({ grantRef, ...g, ...(paying.has(g.uid) ? { paid: true } : {}) })),
    }])),
    person: async (uid: string) => {
      const mine = [...given].filter(([, g]) => g.uid === uid);
      return mine.length || paying.has(uid) ? { orgIds: mine.flatMap(([, g]) => g.orgIds), refs: mine.map(([ref]) => ref), paid: paying.has(uid) } : null;
    },
    idsAfter: async (cursor: string | undefined, limit: number) => [...new Set([...covered.keys(), ...[...given.values()].flatMap((g) => g.orgIds)])].filter((id) => cursor === undefined || id > cursor).sort().slice(0, limit),
  };
  const options = {
    store, collector, catalog: o.catalog ?? SUITE_CATALOG, logger, now: () => now,
    facts, rules: { vat: o.vat ?? { IL: 18 } }, knownVat: engineTaxes(NO_BILLING_TAXES).knownVat,
    paymentsOpen: o.paymentsOpen ?? true, ...(o.jurisdictions ? { jurisdictions: o.jurisdictions } : {}),
  };
  const engine = new BillingEngine(options);
  const verifier = { verify: async (t: string) => { const p = people.get(t); return p ? { uid: p.uid, email: p.email, emailVerified: true, authTime: null } : null; } };
  const app = engineRoutes({ engine, token: TOKEN, operatorToken: OPERATOR, verifier, logger });
  const newOrg = o.newOrg ?? (() => `00000000-0000-4000-9000-${String(++n).padStart(12, '0')}`);
  const call: EngineAdapter['call'] = async (method, path, { body, uid, key, operator } = {}) => {
    const headers: Record<string, string> = { 'x-service-key': operator ? OPERATOR : TOKEN, 'idempotency-key': key ?? `auto-${Math.random()}`, ...(uid ? { authorization: `Bearer ${uid}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) };
    const r = await app.request(path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
    return { status: r.status, body: await r.json() };
  };
  // Two calls at once: the second waits for the first one's job, or it would read a document whose card is being asked.
  let jobs: Promise<unknown> = Promise.resolve();
  const job = () => (jobs = jobs.then(() => engine.job()));
  const adapter: EngineAdapter = {
    // Counts come before the card is tried, and everything else is asked after it: what the job does within a day.
    async call(method, path, opts) {
      if (!path.includes('/quantity/')) await job();
      return call(method, path, opts);
    },
    async advanceTo(day) {
      for (let d = now.toISOString().slice(0, 10); d < day; ) {
        await job();
        d = addDays(d, 1);
        now = noon(d);
        await engine.passDays();
      }
    },
    async seedPerson() { const uid = `person-${Math.random().toString(36).slice(2)}-${++n}`; const p = { uid, email: `${uid}@example.test` }; people.set(uid, p); return p; },
    async seedOrg() { return newOrg(); },
    async cover(orgId, app, plan, uid, interval = 'month') { if (uid !== undefined) paying.add(uid); covered.set(orgId, [{ app, plan, planRef: 'plan-1', interval, currency: 'ILS', renews: true }]); },
    async changeCover(orgId, app, to) {
      const keep = (covered.get(orgId) ?? []).filter((c) => to !== null || c.app !== app);
      covered.set(orgId, keep.map(({ endsOn: _, ...c }) => (c.app !== app || to === null ? c : { ...c, renews: to.endsOn === undefined && !to.failing, ...(to.endsOn ? { endsOn: to.endsOn, paidThrough: to.endsOn } : {}) })));
    },
    async grantPerson(uid, app, plan, orgIds) { const ref = `pg-${++n}`; given.set(ref, { uid, app: app as App, plan, orgIds }); return ref; },
    async planLine(orgId, line) {
      await store.write(async (tx) => {
        const before = await tx.load({ orgIds: [orgId] });
        const ledger = new Ledger({ state: structuredClone(before), now, catalog: SUITE_CATALOG, newId: (p) => `${p}-${++n}`, rules: options.rules });
        ledger.planLine(orgId, line);
        await tx.save(before, ledger.state, now);
      });
    },
    async setCard(id, card) {
      // What the day's job asked of the card before is done by then.
      await job();
      if (card === 'declines') collector.declining.add(`cus_${id}`);
      else collector.declining.delete(`cus_${id}`);
      if (typeof card === 'object') collector.only.set(`cus_${id}`, card.pays);
      else collector.only.delete(`cus_${id}`);
      await engine.saveCard(id, CARD);
    },
    // Not built here yet (BAR-326); service.test.ts holds that the routes answer 404.
    pilotInvoices: false,
    async carry(id, minor) {
      await store.write(async (tx) => {
        const before = await tx.load({ accountIds: [id] }), after = structuredClone(before);
        after.accounts[id]!.carriedMinor = minor;
        await tx.save(before, after, now);
      });
      collector.owed.set(`cus_${id}`, minor);
    },
    /** PAYMENTS_OPEN, as the server has it: what the engine says of sales and what it takes are one setting. */
    async setSales(open) { options.paymentsOpen = open; },
    async events() { return (await store.unsentEvents(new Date('2100-01-01'), 1000)).map(({ tries: _, ...e }) => e); },
  };
  return { engine, options, store, collector, adapter, call, app, people, covered, given, paying, errors, setNow: (d: Date) => { now = d; } };
}
