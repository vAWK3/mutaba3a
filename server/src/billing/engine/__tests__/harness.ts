import { addDays, startOfDay } from '../contract/calendar.js';
import type { EngineAdapter } from '../contract/__tests__/conformance.js';
import { SUITE_CATALOG } from '../catalog.js';
import type { Bill, Collected, Collector, SavedCard } from '../collector.js';
import type { OrgState } from '../ledger.js';
import { engineRoutes } from '../routes.js';
import { BillingEngine } from '../service.js';
import { MemoryEngineStore, type EngineStore } from '../store.js';

export const TOKEN = 'engine-door-key-for-tests';
export const OPERATOR = 'engine-operator-key-for-tests';
export const noon = (day: string) => new Date(startOfDay(day).getTime() + 12 * 3_600_000);

/** Stripe's stand-in. It remembers every payment by id, as Stripe does by idempotency key: asked twice, it takes the money once. */
export class FakeCollector implements Collector {
  readonly declining = new Set<string>();
  readonly results = new Map<string, Collected>();
  readonly bills: Bill[] = [];
  /** Thrown instead of an answer: before the card is asked, or after it was. */
  failBefore: Error | null = null;
  failAfter: Error | null = null;
  readonly pages = new Map<string, SavedCard>();
  async customer(accountId: string) { return `cus_${accountId}`; }
  async collect(bill: Bill): Promise<Collected> {
    if (this.failBefore) throw this.failBefore;
    let r = this.results.get(bill.id);
    if (!r) {
      r = this.declining.has(bill.customer) ? { paid: false } : { paid: true, stripeInvoiceId: `in_${bill.id}` };
      this.results.set(bill.id, r);
      this.bills.push(bill);
    }
    if (this.failAfter) throw this.failAfter;
    return r;
  }
  async cardPage(o: { accountId: string }) { return { url: `https://checkout.example.test/${o.accountId}`, expiresAt: '2027-01-01T00:00:00.000Z' }; }
  async savedCard(sessionId: string) { return this.pages.get(sessionId) ?? null; }
  async invoiceFile(id: string) { return `https://files.example.test/${id}.pdf`; }
}
export const CARD = { brand: 'visa', last4: '4242', expMonth: 12, expYear: 2030 };

export function harness(start: string, o: { store?: EngineStore; newOrg?: () => string } = {}) {
  let now = noon(start);
  let n = 0;
  const people = new Map<string, { uid: string; email: string }>();
  const covered = new Map<string, OrgState['covered']>();
  const store = o.store ?? new MemoryEngineStore();
  const collector = new FakeCollector();
  const errors: unknown[] = [];
  const logger = { info: () => undefined, warn: () => undefined, error: (...a: unknown[]) => { errors.push(a); } } as never;
  const options = {
    store, collector, catalog: SUITE_CATALOG, logger, now: () => now,
    facts: {
      of: async (ids: readonly string[]) => new Map(ids.map((id) => [id, { covered: covered.get(id) ?? [], granted: [] }])),
      idsAfter: async (cursor: string | undefined, limit: number) => [...covered.keys()].filter((id) => cursor === undefined || id > cursor).sort().slice(0, limit),
    },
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
    async cover(orgId, app, plan) { covered.set(orgId, [{ app, plan, planRef: 'plan-1', interval: 'month', currency: 'ILS', renews: true }]); },
    async setCard(id, card) {
      if (card === 'declines') collector.declining.add(`cus_${id}`);
      else collector.declining.delete(`cus_${id}`);
      await engine.saveCard(id, CARD);
    },
    async events() { return (await store.unsentEvents(new Date('2100-01-01'), 1000)).map(({ tries: _, ...e }) => e); },
  };
  return { engine, options, store, collector, adapter, call, app, people, covered, errors, setNow: (d: Date) => { now = d; } };
}
