import type { Month } from './contract/calendar.js';
import { chargeKey, emptyState, type EnginePerson, type OrgState, type State } from './ledger.js';
import type { DiscountTaken, EngineEvent, SoldTo } from './contract/engine/types.js';

/** Which part of the state a call needs. An organization brings its payers; an account, the organizations it pays for. */
export interface Scope {
  /** With every charge of theirs. */
  orgIds?: readonly string[];
  accountIds?: readonly string[];
  /** Firms' own organizations, for who they are on a bill. Every organization's present one comes with it. */
  groupIds?: readonly string[];
  /** The organizations this one pays for as a firm. */
  clientsOf?: string;
  /** Every account this person is on. */
  uid?: string;
  /** What waits for this address: requests to pay, invites. */
  email?: string;
  documentIds?: readonly string[];
  /** The documents of the scope's accounts and organizations: all, or one month's. */
  documents?: 'all' | Month;
}

export interface Answer { status: number; body: unknown }
export interface PaymentLine { orgId: string; line: string; month: string; /** The last month it pays for, when that is past `month`. */ until?: string; quantity?: number; /** The month's minimum was charged, and not the quantity's price. */ minimumMinor?: number; /** What a discount took off: `amountMinor` is what is left. */ discount?: DiscountTaken; amountMinor: number; taxMinor: number }
export interface Payment {
  id: string;
  kind: 'step' | 'document';
  accountId: string;
  orgIds: string[];
  documentId: string | null;
  /** `step`: what the person asked, to run again once it is paid. Gone after that. */
  command: StoredCommand | null;
  /** Who the bill is made out to, until it is finished. Not there on one written before port 0.15.0: then the account's address. */
  billTo?: SoldTo | null;
  currency: string;
  lines: PaymentLine[];
  taxMinor: number;
  totalMinor: number;
  /** What the account owed from bills too small to charge when this was written: asked with it (MUT-2827). */
  carriedMinor: number;
  status: 'pending' | 'paid' | 'declined' | 'held';
  /** On a pending one: the operator found it paid by this invoice (MUT-2748), and what it left owing is already on the account. */
  stripeInvoiceId: string | null;
  createdAt: Date;
  finishedAt: Date | null;
}
export interface StoredCommand {
  op: string; args: unknown[]; person: EnginePerson; key: string; hash: string; status: number;
  /** MUT-2740: the taxes that were on when the payment was written, by country. Not there on one written up to api 0.44.7. */
  vat?: Record<string, number>;
}
/** The firm a step puts an organization under: `setPayer` and `createOrg` have it in their third argument. */
export const groupOf = (c: Pick<StoredCommand, 'op' | 'args'> | null): string | undefined => (c?.op === 'setPayer' || c?.op === 'createOrg' ? (c.args[2] as { group?: string }).group : undefined);
export type QueuedEvent = EngineEvent & { tries: number };

/** Inside one write. Nobody else writes to the engine until it ends. */
export interface EngineTx {
  load(scope: Scope): Promise<State>;
  /** Writes what differs. A charge that is new is inserted, never merged into one that is there. */
  save(before: State, after: State, now: Date): Promise<void>;
  answer(key: string): Promise<(Answer & { hash: string }) | null>;
  keepAnswer(key: string, hash: string, answer: Answer, now: Date): Promise<void>;
  payment(id: string): Promise<Payment | null>;
  putPayment(payment: Payment): Promise<void>;
  /** Payments that nobody has finished: still waiting on one of these, or held for the operator on one of the organizations. */
  /** `group`: also a step that puts a client under this firm, for its bill is in the firm's name. */
  waiting(of: { orgIds: readonly string[]; accountIds: readonly string[]; group?: string }): Promise<Payment[]>;
  /** What the operator did by hand, in the audit log of each of these organizations. Throws when none of them has one. */
  note(note: OperatorNote, now: Date): Promise<void>;
}
/** MUT-2748. `facts`: ids and amounts, no person's name. */
export interface OperatorNote { orgIds: readonly string[]; action: 'billing.payment_retried' | 'billing.payment_closed'; paymentId: string; reason: string; facts: Record<string, string | number | boolean | null> }

export interface EngineStore {
  /** One at a time, across every instance. Rolled back when `fn` throws. */
  write<T>(fn: (tx: EngineTx) => Promise<T>): Promise<T>;
  read(scope: Scope): Promise<State>;
  /** What is kept of these organizations, and nothing of who pays: read on every gated request. */
  orgs(ids: readonly string[]): Promise<Map<string, OrgState>>;
  payment(id: string): Promise<Payment | null>;
  waitingPayments(before: Date): Promise<Payment[]>;
  /** Held for the operator, and those they retried that the job hasn't finished. */
  heldPayments(): Promise<Payment[]>;
  /** Organizations whose last day is before `day`, less those a step's payment waits on. */
  behind(day: string, limit: number): Promise<string[]>;
  /** Documents to try the card for: due, or open with a try on or before `day`. Not one that is being paid. */
  toCollect(day: string, orgId?: string): Promise<{ id: string; issuedOn: string; status: string }[]>;
  orgIdsAfter(cursor: string | undefined, limit: number): Promise<string[]>;
  countedOrgIds(): Promise<string[]>;
  unsentEvents(now: Date, limit: number): Promise<QueuedEvent[]>;
  eventSent(id: string, at: Date): Promise<void>;
  eventFailed(id: string, nextAt: Date): Promise<void>;
  prune(before: Date): Promise<void>;
}

/** The engine's store in memory: tests and nothing else. It keeps the whole state and gives all of it to every call. */
export class MemoryEngineStore implements EngineStore {
  private s: State = emptyState();
  private answers = new Map<string, Answer & { hash: string }>();
  private payments = new Map<string, Payment>();
  private sent = new Map<string, { sentAt: Date | null; nextAt: Date; tries: number }>();
  private turn: Promise<unknown> = Promise.resolve();

  write<T>(fn: (tx: EngineTx) => Promise<T>): Promise<T> {
    const run = async () => {
      const kept = structuredClone({ s: this.s, answers: this.answers, payments: this.payments });
      try {
        return await fn(this.tx);
      } catch (e) {
        Object.assign(this, kept);
        throw e;
      }
    };
    const mine = this.turn.then(run, run);
    this.turn = mine.catch(() => undefined);
    return mine;
  }
  private readonly tx: EngineTx = {
    load: async () => ({ ...structuredClone(this.s), events: [] }),
    save: async (before, after) => {
      for (const key of Object.keys(after.charges)) if (!before.charges[key] && this.s.charges[key]) throw new Error(`charge ${key} exists`);
      const next = structuredClone(after);
      for (const o of Object.values(next.orgs)) { Object.assign(o, { covered: [], granted: [] }); delete o.behind; }
      this.s = { ...next, given: {}, events: [...this.s.events, ...next.events] };
    },
    answer: async (key) => structuredClone(this.answers.get(key) ?? null),
    keepAnswer: async (key, hash, a) => { this.answers.set(key, structuredClone({ hash, ...a })); },
    payment: async (id) => this.payment(id),
    putPayment: async (p) => { this.payments.set(p.id, structuredClone(p)); },
    waiting: async ({ orgIds, accountIds, group }) => [...this.payments.values()].filter((p) => (p.status === 'pending' && (accountIds.includes(p.accountId) || (group !== undefined && groupOf(p.command) === group))) || (['pending', 'held'].includes(p.status) && p.orgIds.some((o) => orgIds.includes(o)))),
    note: async (note) => { this.notes.push(structuredClone(note)); },
  };
  async read(): Promise<State> { return { ...structuredClone(this.s), events: [] }; }
  /** MUT-2653: the account purge's side reads and changes the kept state itself (`closure.ts`). */
  amend<T>(fn: (state: State, payments: Payment[]) => T): T { return fn(this.s, [...this.payments.values()]); }
  async orgs(ids: readonly string[]) { return new Map(ids.flatMap((id) => (this.s.orgs[id] ? [[id, structuredClone(this.s.orgs[id])] as const] : []))); }
  async payment(id: string) { return structuredClone(this.payments.get(id) ?? null); }
  async waitingPayments(before: Date) { return [...this.payments.values()].filter((p) => p.status === 'pending' && p.createdAt <= before); }
  async heldPayments() { return structuredClone([...this.payments.values()].filter((p) => p.status === 'held' || (p.status === 'pending' && p.stripeInvoiceId !== null))); }
  readonly notes: OperatorNote[] = [];
  async behind(day: string, limit: number) {
    const held = new Set([...this.payments.values()].filter((p) => p.status === 'pending' && p.kind === 'step').flatMap((p) => p.orgIds));
    return Object.entries(this.s.orgs).filter(([id, o]) => o.day < day && !held.has(id)).map(([id]) => id).slice(0, limit);
  }
  async toCollect(day: string, orgId?: string) {
    return Object.values(this.s.invoices).filter((i) => i.paymentId === undefined && (i.status === 'due' || (i.status === 'open' && i.tryOn !== undefined && i.tryOn <= day)) && (orgId === undefined || i.lines.some((l) => l.orgId === orgId)));
  }
  async orgIdsAfter(cursor: string | undefined, limit: number) { return Object.keys(this.s.orgs).filter((id) => cursor === undefined || id > cursor).sort().slice(0, limit); }
  async countedOrgIds() { return Object.entries(this.s.orgs).filter(([, o]) => [...o.lines, ...o.counted].some((l) => l.kind === 'per_unit')).map(([id]) => id); }
  async unsentEvents(now: Date, limit: number) {
    return this.s.events.filter((e) => { const q = this.sent.get(e.id); return !q || (q.sentAt === null && q.nextAt <= now); }).slice(0, limit).map((e) => ({ ...e, tries: this.sent.get(e.id)?.tries ?? 0 }));
  }
  async eventSent(id: string, at: Date) { this.sent.set(id, { sentAt: at, nextAt: at, tries: (this.sent.get(id)?.tries ?? 0) + 1 }); }
  async eventFailed(id: string, nextAt: Date) { this.sent.set(id, { sentAt: null, nextAt, tries: (this.sent.get(id)?.tries ?? 0) + 1 }); }
  async prune() { /* A test ends before anything is old. */ }

  /** Every event so far, for the suite. */
  get events(): readonly EngineEvent[] { return this.s.events; }
  get allPayments(): readonly Payment[] { return [...this.payments.values()]; }
  get charges() { return Object.values(this.s.charges).map((c) => ({ key: chargeKey(c), ...c })); }
}
