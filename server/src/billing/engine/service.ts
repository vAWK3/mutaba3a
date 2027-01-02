import { createHash, randomUUID } from 'node:crypto';
import type { Logger } from '../../logger.js';
import type { Catalog } from './contract/catalog.schema.js';
import { dayOf, startOfDay, type Month } from './contract/calendar.js';
import type { PaymentMethod, PersonMovePlan } from './contract/engine/types.js';
import type { JurisdictionTable } from './contract/jurisdictions.js';
import { BillHeld, type Collected, type Collector } from './collector.js';
import type { Owed } from './held.js';
import { appOf, emptyOrg, EngineError, Ledger, RULES, sameParty, type EnginePerson, type EngineRules, type GivenGrant, type OrgState, type OwnDocument, type State } from './ledger.js';
import { groupOf, type Answer, type EngineStore, type EngineTx, type OperatorNote, type Payment, type PaymentLine, type Scope, type StoredCommand } from './store.js';
import { isReviewers, REVIEWERS_PROFILE_ID } from '../../reviewers.js';

/** What a person's own plan and MTB3A's grants already give an organization, read from today's facts. */
export type PersonFacts = Pick<OrgState, 'covered' | 'granted' | 'behind'> & {
  /** The plans MTB3A's operator gave: the owner's, over all they own, or the organization's. As given: whether one was moved, the engine knows. */
  given?: readonly (Omit<GivenGrant, 'orgs'> & { grantRef: string })[];
  /** Apps the person had a trial of on their own. */ trialled?: readonly string[] };
export interface FactsReader {
  of(orgIds: readonly string[], now: Date): Promise<ReadonlyMap<string, PersonFacts>>;
  /** Organizations after `cursor`, by id, that may have any. */
  idsAfter(cursor: string | undefined, limit: number): Promise<string[]>;
  /** Somebody by their Barmajiyat uid: what they own, their grants with the ended ones, and whether they have or had a paid plan. */
  person(uid: string): Promise<{ orgIds: string[]; refs: string[]; paid: boolean } | null>;
}

export interface EngineServiceOptions {
  store: EngineStore;
  collector: Collector;
  facts: FactsReader;
  catalog: Catalog;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  now?: () => Date;
  rules?: Partial<EngineRules>;
  /** The vendored table unless a test has its own. */
  jurisdictions?: JurisdictionTable;
  /** PAYMENTS_OPEN (ADR-811). Only `true` sells: absent, nothing is sold and no card is asked. */
  paymentsOpen?: boolean;
  /** MUT-2740: a country's tax in percent, switched on or off: for a taxed payment that doesn't say its own. */
  knownVat?: (country: string) => number | undefined;
  /** Something needs the operator: a payment is held. */
  alert?: (paymentId: string) => void;
  /** Something was written, so there may be news for the billing service. It must not throw. */
  written?: () => void;
}

/** The answer isn't known yet: the door says so, and asks again with the same key. */
export class EngineBusy extends Error {
  constructor() { super('a payment is still being made'); }
}

/** A business whose days up to today have not passed: nothing is changed or charged for it until they have. */
export class DaysBehind extends EngineBusy {}
/** A document whose payment, or refusal, could not be written down, or some of which a held payment already asked for: its card isn't asked. */
export class DocumentStuck extends EngineBusy {}
/** What may go on while a document is stuck because of another business on it. Not who pays: that waits for the document (BAR-354). */
const BESIDE_STUCK = new Set<string>(['putLine', 'endLine', 'endPlanned', 'givePlan', 'changeGift', 'markTrialUsed', 'putDiscount', 'dropDiscount', 'putSetupFee', 'dropSetupFee', 'setSoldTo', 'documentIssued', 'handover', 'askPayer', 'deny', 'withdraw']);

/** MUT-2748: only a held payment is settled by hand, and only once. */
export class NotHeld extends Error {
  constructor() { super('the payment is not held'); }
}

/** More is owed from small bills than the buyer was shown: nothing was charged, and the price is shown again. */
export class PriceChanged extends EngineError {
  constructor() { super('PRICE_CHANGED'); }
}

const PAGE = 24;
const BATCH = 50;
/** Counts come on the morning of the 4th and belong on the same document, so the card waits for noon. */
const COLLECT_HOUR = 12;
/** A payment older than this and still waiting was left behind by a crash. */
const LEFT_BEHIND_MS = 2 * 60_000;
const ANSWER_DAYS = 30;
const FILE_MINUTES = 5;

/** A write: the ledger's method and what it is called with. `orgId`, `accountId`: what it touches. */
export interface Write {
  op: StepOp;
  args: unknown[];
  person: EnginePerson;
  key: string;
  /** What the key stands for: the whole request. */
  request: unknown;
  orgId?: string;
  accountId?: string;
  status?: number;
  /** MUT-2827: what the buyer was shown from earlier small bills. Left out: the caller can't say, and isn't refused. */
  shownCarriedMinor?: number;
}
const STEP_OPS = ['createAccount', 'editAccount', 'setManager', 'inviteManager', 'withdrawManagerInvite', 'takeUpManagerInvites', 'giveAccount', 'setPayer', 'askPayer', 'approve', 'deny', 'withdraw', 'stopPaying', 'keepPaying', 'handover', 'putLine', 'endLine', 'endPlanned', 'moveCover', 'undoMove', 'givePlan', 'changeGift', 'markTrialUsed', 'putSetupFee', 'dropSetupFee', 'putDiscount', 'dropDiscount', 'createOrg', 'setSoldTo', 'documentIssued'] as const;
/** Steps that sell, or bring a payer or a price. Closed, they are refused as a price that doesn't exist: the live door knows it. */
const SELLING: ReadonlySet<string> = new Set<(typeof STEP_OPS)[number]>(['createAccount', 'setPayer', 'askPayer', 'keepPaying', 'approve', 'putLine', 'putSetupFee', 'createOrg']);
/** An organization's own details: they can change who its clients' bills are made out to. */
const DETAILS: ReadonlySet<string> = new Set<(typeof STEP_OPS)[number]>(['createOrg', 'setSoldTo']);
type StepOp = (typeof STEP_OPS)[number] | 'setQuantity';

const hashOf = (request: unknown) => createHash('sha256').update(canonical(request)).digest('hex');
/** JSON with sorted keys, so the same request always reads the same. */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map((x) => canonical(x ?? null)).join(',')}]`;
  if (v !== null && typeof v === 'object') return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}

/**
 * MUT-2571: the billing engine. The rules are in `ledger.ts`; here are the clock, the store and the card. Nothing asks
 * Stripe inside a write: a payment row is written first, the card is asked, then a second write says how it went.
 */
export class BillingEngine {
  private readonly o: EngineServiceOptions;
  private readonly now: () => Date;
  constructor(options: EngineServiceOptions) {
    this.o = options;
    this.now = options.now ?? (() => new Date());
  }

  private get closed(): boolean { return this.o.paymentsOpen !== true; }
  /** Refuses whatever sells while payments are closed. */
  private selling(): void { if (this.closed) throw new EngineError('NO_PRICE'); }

  private async commit<T>(fn: (tx: EngineTx) => Promise<T>): Promise<T> {
    const out = await this.o.store.write(fn);
    this.o.written?.();
    return out;
  }

  // ─── State and rules ──────────────────────────────────────────────────────

  private ledger(state: State, facts: ReadonlyMap<string, PersonFacts>, now: Date, rules: Partial<EngineRules> = this.o.rules ?? {}): Ledger {
    for (const [id, f] of facts) {
      const has = f.covered.length > 0 || f.granted.length > 0 || !!f.given?.length || !!f.trialled?.length || !!f.behind?.length;
      if (!state.orgs[id] && has) state.orgs[id] = emptyOrg(dayOf(now));
      const org = state.orgs[id];
      if (!org) continue;
      Object.assign(org, structuredClone({ covered: f.covered, granted: f.granted }));
      if (f.behind?.length) org.behind = structuredClone(f.behind); else delete org.behind;
      // The person had the trial on their own: the organization gets no second one.
      for (const app of [...f.covered.map((c) => c.app), ...(f.trialled ?? [])]) if (!org.trials.includes(app)) org.trials.push(app);
      for (const { grantRef, ...g } of f.given ?? []) {
        const given = (state.given[grantRef] ??= { ...g, orgs: [] });
        if (!org.planGrants.some((x) => x.grantRef === grantRef)) given.orgs.push(id);
      }
    }
    const ledger = new Ledger({ state, now, catalog: this.o.catalog, newId: (prefix) => `${prefix}_${randomUUID().replaceAll('-', '')}`, known: new Set(facts.keys()), exempt: isReviewers, rules, ...(this.o.jurisdictions ? { jurisdictions: this.o.jurisdictions } : {}) });
    // BAR-341: always yes or no, from the setting that refuses a purchase.
    ledger.setSales(!this.closed);
    return ledger;
  }

  /** What one call sees. It changes nothing. */
  async look<T>(scope: Scope, ask: (ledger: Ledger) => T): Promise<T> {
    await this.passDays();
    const now = this.now();
    const [state, facts] = await Promise.all([this.o.store.read(scope), this.o.facts.of(scope.orgIds ?? [], now)]);
    return ask(this.ledger(state, facts, now));
  }

  /** A price somebody asks for before buying. */
  async offer<T>(scope: Scope, ask: (ledger: Ledger) => T): Promise<T> {
    this.selling();
    return this.look(scope, ask);
  }

  /** What is on. A change nobody wrote here (a person's plan began or ended) gets its version and event now. */
  async entitlements(orgId: string) {
    const versionOf = (l: Ledger) => { const before = l.entitlements(orgId); l.notice(); return { before, after: l.entitlements(orgId) }; };
    const seen = await this.look({ orgIds: [orgId] }, versionOf);
    if (seen.before.version === seen.after.version) return seen.after;
    return this.change([orgId], this.now(), (l) => { l.notice(); return l.entitlements(orgId); });
  }

  /** One write to some organizations that asks no card. */
  private async change<T>(orgIds: readonly string[], now: Date, fn: (ledger: Ledger) => T, extra: Scope = {}, also?: (tx: EngineTx) => Promise<void>): Promise<T> {
    const facts = await this.o.facts.of(orgIds, now);
    return this.commit(async (tx) => {
      const before = await tx.load({ orgIds, ...extra });
      const ledger = this.ledger(structuredClone(before), facts, now);
      const out = fn(ledger);
      await tx.save(before, ledger.state, now);
      await also?.(tx);
      return out;
    });
  }

  // ─── Writes a person or the door asks for ─────────────────────────────────

  async write(w: Write): Promise<Answer> {
    const hash = hashOf(w.request);
    // Three rounds: finish somebody else's payment, collect what is due, then this one.
    let again = false;
    for (let round = 0; round < 4; round++) {
      // Each round: an organization's days wait while a payment of its does, and pass before anything else changes there.
      await this.passDays();
      // Whoever pays or whatever is on changes only after this month's document has been tried.
      if (!this.closed && w.orgId !== undefined && w.op !== 'setQuantity') for (const d of await this.o.store.toCollect(dayOf(this.now()), w.orgId)) if (d.status === 'due') {
        await this.collectDocument(d.id).catch((err: unknown) => { if (!(err instanceof DocumentStuck) || !BESIDE_STUCK.has(w.op)) throw err; });
      }
      let r;
      try { r = await this.tryWrite(w, hash); }
      catch (err) {
        // Its day may only have been waiting for a payment that is done now, or begun during this call: passed once more before saying no.
        if (!(err instanceof DaysBehind) || again) throw err;
        again = true;
        this.passed = '';
        continue;
      }
      if ('answer' in r) return r.answer;
      // Left behind before payments closed: whether its money was taken shows only by asking the card again.
      if (this.closed) throw new EngineBusy();
      let own: Answer | null = null;
      for (const p of r.finish) {
        // Somebody else's: its answer, or its refusal, is not this call's. This one is still to be done.
        const mine = p.command?.key === w.key;
        const answer = await this.finish(p).catch((err: unknown) => { if (mine || !(err instanceof EngineError)) throw err; return null; });
        if (mine) own = answer ?? own;
      }
      if (own) return own;
    }
    throw new EngineBusy();
  }

  private async tryWrite(w: Write, hash: string): Promise<{ answer: Answer } | { finish: Payment[] }> {
    const now = this.now();
    const orgIds = w.orgId !== undefined ? [w.orgId] : [];
    const facts = await this.o.facts.of(orgIds, now);
    return this.commit(async (tx) => {
      const kept = await tx.answer(w.key);
      if (kept && kept.hash !== hash) throw new EngineError('IDEMPOTENCY_CONFLICT');
      if (kept) return { answer: { status: kept.status, body: kept.body } };
      if (SELLING.has(w.op)) this.selling();
      // MUT-2860: nothing is sold to the store reviewers' business, so it is never charged.
      if (SELLING.has(w.op) && isReviewers(w.orgId)) throw new EngineError('NO_PRICE');
      const before = await tx.load({ ...this.scopeOf(w), ...(w.op === 'moveCover' ? this.giverOf(w, facts) : {}) });
      const waiting = w.op === 'setQuantity' ? [] : await tx.waiting({ orgIds, accountIds: DETAILS.has(w.op) ? Object.keys(before.accounts) : w.accountId !== undefined ? [w.accountId] : [], ...(DETAILS.has(w.op) && w.orgId !== undefined ? { group: w.orgId } : {}) });
      // Money may have been taken for a held one: nothing more is charged here until the operator has looked.
      if (waiting.some((p) => p.status === 'held')) throw new EngineBusy();
      if (waiting.length) return { finish: waiting };
      // Its days could not pass: nothing is bought, changed or charged on a day that is over. A count is only kept.
      if (w.op !== 'setQuantity' && this.behind(before, orgIds)) throw new DaysBehind();
      const state = structuredClone(before);
      const ledger = this.ledger(state, facts, now);
      ledger.free = this.closed;
      const command: StoredCommand = { op: w.op, args: w.args, person: w.person, key: w.key, hash, status: w.status ?? 200, vat: { ...(this.o.rules?.vat ?? RULES.vat) } };
      // Before anything is done, also for what charges nothing today: the buyer is shown the price again.
      if (w.shownCarriedMinor !== undefined && ledger.owes(w.accountId ?? (w.op === 'putLine' ? ledger.payingAccountId(w.orgId!, (w.args[1] as { line: string }).line) : undefined)) > w.shownCarriedMinor) throw new PriceChanged();
      const answer = this.run(ledger, command);
      const bill = this.billOf(ledger);
      if (bill) {
        this.selling();
        // One bill of an account at a time: what it carries goes on one of them, and the next must know what that one left.
        // Stripe also prints the customer's details as they are at that moment, and two bills of one account can be for different organizations.
        const others = await tx.waiting({ orgIds: [], accountIds: [bill.accountId] });
        if (others.length) return { finish: others };
        const payment: Payment = { id: `pay_${randomUUID().replaceAll('-', '')}`, kind: 'step', orgIds, documentId: null, command, ...bill, status: 'pending', stripeInvoiceId: null, createdAt: now, finishedAt: null };
        await tx.putPayment(payment);
        return { finish: [payment] };
      }
      await tx.save(before, ledger.state, now);
      await tx.keepAnswer(w.key, hash, answer, now);
      return { answer };
    });
  }
  /** The person's address always: it is kept with them, and may have been somebody else's. */
  private scopeOf({ op, args, orgId, accountId, person }: Pick<Write, 'op' | 'args' | 'orgId' | 'accountId' | 'person'>): Scope {
    const group = groupOf({ op, args });
    return { ...(group !== undefined ? { groupIds: [group] } : {}), ...(DETAILS.has(op) && orgId !== undefined ? { clientsOf: orgId } : {}), ...(orgId !== undefined ? { orgIds: [orgId] } : {}), ...(accountId !== undefined ? { accountIds: [accountId] } : {}), ...(person.email !== undefined ? { email: person.email } : {}) };
  }
  /** A grant isn't moved when the person it was given to was ever charged: that needs their accounts and every document. */
  private giverOf(w: Write, facts: ReadonlyMap<string, PersonFacts>): Scope {
    const { grantRef } = w.args[1] as { grantRef: string };
    const uid = facts.get(w.orgId!)?.given?.find((g) => g.grantRef === grantRef)?.uid;
    return uid === undefined ? {} : { uid, documents: 'all' };
  }
  private run(ledger: Ledger, c: StoredCommand): Answer {
    ledger.met(c.person);
    ledger.mode = c.op === 'setQuantity' ? 'schedule' : 'step';
    if (c.op !== 'setQuantity' && !(STEP_OPS as readonly string[]).includes(c.op)) throw new Error(`unknown step ${c.op}`);
    const call = ledger[c.op as StepOp] as (...args: unknown[]) => unknown;
    return { status: c.status, body: call.apply(ledger, c.args) ?? { ok: true } };
  }

  /** What the card must pay for the step that just ran; null for nothing. */
  private billOf(ledger: Ledger): Pick<Payment, 'accountId' | 'billTo' | 'currency' | 'lines' | 'taxMinor' | 'totalMinor' | 'carriedMinor'> | null {
    const keys = [...ledger.taken], rows = keys.map((k) => ledger.state.charges[k]!);
    const totalMinor = rows.reduce((n, c) => n + c.totalMinor, 0);
    if (totalMinor === 0) return null;
    return { accountId: rows[0]!.accountId!, billTo: ledger.state.invoices[rows[0]!.invoiceId!]!.billTo, currency: rows[0]!.currency, lines: rows.map((c, n) => { const until = ledger.takenTo.get(keys[n]!); return { ...lineOf(c), ...(until !== undefined ? { until } : {}) }; }), taxMinor: rows.reduce((n, c) => n + c.taxMinor, 0), totalMinor, carriedMinor: ledger.state.accounts[rows[0]!.accountId!]!.carriedMinor ?? 0 };
  }

  // ─── The card ─────────────────────────────────────────────────────────────

  /** Asks the card and writes how it went. A step's answer; null for a document, or when another call got there first. */
  private finish(p: Payment): Promise<Answer | null> {
    // Calls that wait for the same payment wait for one ask: a second could put its customer's details back under the next bill.
    const asked = this.finishing.get(p.id) ?? this.finishOnce(p).finally(() => { this.finishing.delete(p.id); });
    this.finishing.set(p.id, asked);
    return asked;
  }
  private readonly finishing = new Map<string, Promise<Answer | null>>();
  private async finishOnce(p: Payment): Promise<Answer | null> {
    let result: Collected;
    try {
      result = p.totalMinor === 0 ? { paid: true, stripeInvoiceId: '' } : await this.ask(p);
      // MUT-2748: what it left owing was written when it was retried. Other bills may have changed it since.
      if (p.stripeInvoiceId !== null && result.paid) { const { leftMinor: _known, ...rest } = result; result = rest; }
    } catch (err) {
      if (err instanceof BillHeld) await this.hold(p, err, err.taken);
      else this.o.logger.warn({ paymentId: p.id, code: (err as { code?: unknown }).code ?? null, name: (err as Error).name }, 'billing engine: the card could not be asked; it is asked again');
      throw new EngineBusy();
    }
    try {
      return p.kind === 'step' ? await this.finishStep(p, result) : await this.finishDocument(p, result);
    } catch (err) {
      // Refused by the card, and written so. Paid, the step itself can answer the same: another bill of the organization is unpaid.
      if (!result.paid && err instanceof EngineError && err.code === 'PAYMENT_FAILED') throw err;
      // The money was taken and the step no longer fits. Nothing is guessed: the operator looks.
      if (result.paid) await this.hold(p, err as Error, result);
      throw new EngineBusy();
    }
  }
  private async ask(p: Payment): Promise<Collected> {
    const customer = await this.customerOf(p.accountId);
    const { billTo } = (await this.o.store.read({ accountIds: [p.accountId] })).accounts[p.accountId]!;
    return this.o.collector.collect({ id: p.id, customer, billTo: { ...(p.billTo ?? billTo), email: billTo.email }, currency: p.currency, lines: p.lines, taxMinor: p.taxMinor, totalMinor: p.totalMinor, carriedMinor: p.carriedMinor, since: p.createdAt, ...(p.stripeInvoiceId !== null ? { paidBy: p.stripeInvoiceId } : {}) });
  }
  private async hold(p: Payment, err: Error, asked?: Extract<Collected, { paid: true }>): Promise<void> {
    const held = await this.commit(async (tx) => {
      // Another server finished it: what it wrote stands, and so does what it says is owed.
      if ((await tx.payment(p.id))?.status !== 'pending') return false;
      await tx.putPayment({ ...p, status: 'held', stripeInvoiceId: asked?.stripeInvoiceId ?? p.stripeInvoiceId, finishedAt: this.now() });
      if (asked?.leftMinor === undefined) return true;
      // What Stripe says is owed now is so whatever became of the step: without it every later bill of the account is held too.
      const before = await tx.load({ accountIds: [p.accountId] }), after = structuredClone(before);
      after.accounts[p.accountId]!.carriedMinor = asked.leftMinor;
      await tx.save(before, after, this.now());
      return true;
    });
    if (!held) return;
    this.o.logger.error({ paymentId: p.id, accountId: p.accountId, reason: err.message }, 'billing engine: a payment needs the operator');
    this.o.alert?.(p.id);
  }

  /**
   * MUT-2748: the operator saw in Stripe that this held payment was paid by this invoice. The job finishes it and reads that
   * invoice: no card is asked. `owed`: what the account owes from small bills, by what Stripe says now.
   */
  async retryHeld(id: string, by: { stripeInvoiceId: string; owed?: Owed }, note: Pick<OperatorNote, 'reason' | 'facts'>): Promise<void> {
    await this.commit(async (tx) => {
      const p = await this.heldOne(tx, id);
      // Its bill would change what is owed while this is written.
      if ((await tx.waiting({ orgIds: [], accountIds: [p.accountId] })).length) throw new EngineBusy();
      await this.owes(tx, p.accountId, by.owed);
      await tx.putPayment({ ...p, status: 'pending', stripeInvoiceId: by.stripeInvoiceId, finishedAt: null });
      await tx.note({ ...note, orgIds: p.orgIds, action: 'billing.payment_retried', paymentId: id }, this.now());
    });
  }
  /** MUT-2748: the operator saw in Stripe that nothing is kept for this held payment. It ends as a refused card does, and a month's bill is asked for again from tomorrow. */
  async closeHeld(id: string, note: Pick<OperatorNote, 'reason' | 'facts'>, owed?: Owed): Promise<void> {
    const seen = await this.o.store.payment(id);
    if (!seen) throw new NotHeld();
    await this.change(seen.orgIds, this.now(), (l) => {
      if (seen.documentId !== null && l.state.invoices[seen.documentId]?.paymentId === id) l.closed(seen.documentId);
    }, seen.documentId !== null ? { documentIds: [seen.documentId] } : {}, async (tx) => {
      const p = await this.heldOne(tx, id);
      if (owed && (await tx.waiting({ orgIds: [], accountIds: [p.accountId] })).length) throw new EngineBusy();
      await this.owes(tx, p.accountId, owed);
      await tx.putPayment(this.done(p, { paid: false }));
      await tx.note({ ...note, orgIds: p.orgIds, action: 'billing.payment_closed', paymentId: id }, this.now());
    });
  }
  private async owes(tx: EngineTx, accountId: string, owed: Owed | undefined): Promise<void> {
    if (!owed) return;
    const before = await tx.load({ accountIds: [accountId] }), after = structuredClone(before), account = after.accounts[accountId]!;
    if ((account.carriedMinor ?? 0) !== owed.from) throw new EngineBusy();
    account.carriedMinor = owed.to;
    await tx.save(before, after, this.now());
  }
  private async heldOne(tx: EngineTx, id: string): Promise<Payment> {
    const p = await tx.payment(id);
    if (p?.status !== 'held') throw new NotHeld();
    return p;
  }
  private done(p: Payment, result: Collected): Payment {
    return { ...p, command: null, billTo: null, status: result.paid ? 'paid' : 'declined', stripeInvoiceId: result.paid ? result.stripeInvoiceId || null : null, finishedAt: this.now() };
  }

  private async finishStep(p: Payment, result: Collected): Promise<Answer | null> {
    const c = p.command!;
    const facts = await this.o.facts.of(p.orgIds, p.createdAt);
    const out = await this.commit(async (tx): Promise<Answer | null | 'declined'> => {
      if ((await tx.payment(p.id))?.status !== 'pending') return tx.answer(c.key);
      await tx.putPayment(this.done(p, result));
      if (!result.paid) return 'declined';
      const [orgId] = p.orgIds;
      const before = await tx.load(this.scopeOf({ op: c.op as StepOp, args: c.args, ...(orgId !== undefined ? { orgId } : {}), accountId: p.accountId, person: c.person }));
      const state = structuredClone(before);
      // The same moment and the same taxes as the first time, so the same rules give the same amounts.
      const ledger = this.ledger(state, facts, p.createdAt, { ...this.o.rules, vat: this.vatOf(p, state) });
      // The answer says what is owed after this bill, not before it.
      if (result.leftMinor !== undefined) state.accounts[p.accountId]!.carriedMinor = result.leftMinor;
      const answer = this.run(ledger, c);
      const bill = this.billOf(ledger);
      if (bill?.totalMinor !== p.totalMinor || bill.accountId !== p.accountId || (p.billTo && !sameParty(p.billTo, bill.billTo!))) throw new Error('the step changed after it was paid');
      const [first] = ledger.taken;
      this.carry(ledger.state, p.accountId, ledger.state.charges[first!]!.invoiceId!, result);
      for (const key of ledger.taken) ledger.state.invoices[ledger.state.charges[key]!.invoiceId!]!.stripeInvoiceId = result.stripeInvoiceId;
      await tx.save(before, ledger.state, this.now());
      await tx.keepAnswer(c.key, c.hash, answer, this.now());
      return answer;
    });
    // Its organization's days were not passed while the payment waited.
    this.passed = '';
    if (out === 'declined') throw new EngineError('PAYMENT_FAILED');
    return out && { status: out.status, body: out.body };
  }

  /** The taxes a step's payment was written with, never today's setting: the customer was shown that total, and may have paid it. */
  private vatOf(p: Payment, state: State): Record<string, number> {
    if (p.command?.vat) return p.command.vat;
    const country = state.accounts[p.accountId]?.billTo.address.country;
    const percent = p.taxMinor > 0 && country !== undefined ? this.o.knownVat?.(country) : undefined;
    return percent === undefined ? {} : { [country!]: percent };
  }

  /** What was charged beside the bill goes on it, and what the account owes now is kept for the next one. Nothing asked, nothing changes. */
  private carry(state: State, accountId: string, documentId: string, { carriedMinor = 0, leftMinor }: Extract<Collected, { paid: true }>): void {
    if (carriedMinor > 0) state.invoices[documentId]!.carriedMinor = carriedMinor;
    if (leftMinor !== undefined) state.accounts[accountId]!.carriedMinor = leftMinor;
  }

  private async finishDocument(p: Payment, result: Collected): Promise<null> {
    await this.change(p.orgIds, this.now(), (l) => {
      const doc = l.state.invoices[p.documentId!];
      if (doc?.paymentId !== p.id) return;
      if (result.paid && result.stripeInvoiceId) doc.stripeInvoiceId = result.stripeInvoiceId;
      if (result.paid) this.carry(l.state, doc.accountId, doc.id, result);
      l.collected(doc.id, result.paid);
    }, { documentIds: [p.documentId!] }, async (tx) => { if ((await tx.payment(p.id))?.status === 'pending') await tx.putPayment(this.done(p, result)); });
    return null;
  }

  /** Tries the account's card for one document. */
  private async collectDocument(id: string): Promise<void> {
    if (this.closed) return;
    const now = this.now(), known = await this.o.store.read({ documentIds: [id] });
    const { accountId } = known.invoices[id] ?? {};
    if (accountId === undefined) return;
    // MUT-2860: what the store reviewers' business had on it is taken off first, and nobody's card is asked for that.
    if (Object.values(known.charges).some((c) => c.invoiceId === id && c.status !== 'paid' && isReviewers(c.orgId))) await this.change([REVIEWERS_PROFILE_ID], now, () => undefined, { documentIds: [id] });
    const facts = await this.o.facts.of([...new Set(Object.values(known.charges).filter((c) => c.invoiceId === id).map((c) => c.orgId))], now);
    const payment = await this.commit(async (tx) => {
      // One bill of an account at a time (see tryWrite).
      const others = await tx.waiting({ orgIds: [], accountIds: [accountId] });
      if (others.length) return { others };
      const before = await tx.load({ documentIds: [id] });
      const state = structuredClone(before);
      const doc = state.invoices[id];
      if (!doc || doc.paymentId !== undefined || (doc.status !== 'due' && doc.status !== 'open')) return null;
      const rows = Object.values(state.charges).filter((c) => c.invoiceId === id);
      // MUT-2878: a new payer's card is already asked for some of it, or was and the operator has to look. Nobody pays for it twice.
      // A month of an app's plan is one thing, whichever plan it names: a held upgrade is written on the bigger one.
      const listed = (line: string) => this.o.catalog.apps.flatMap((a) => a.lines).find((l) => l.line === line);
      const bought = (line: string): string => (listed(line)?.plan ? appOf(line) : line);
      // And an add-on the held plan includes is paid for in it.
      const paysFor = (held: string, line: string): boolean => bought(held) === bought(line) || (listed(held)?.includes?.includes(line) ?? false);
      const elsewhere = (await tx.waiting({ orgIds: [...new Set(rows.map((c) => c.orgId))], accountIds: [] })).filter((p) => p.lines.some((l) => rows.some((c) => c.orgId === l.orgId && paysFor(l.line, c.line) && c.month >= l.month && c.month <= (l.until ?? l.month))));
      if (elsewhere.some((p) => p.status === 'held')) throw new DocumentStuck();
      if (elsewhere.length) return { others: elsewhere };
      // Either answer of the card must be one that can be written down: tried on a copy before any money is taken.
      for (const paid of [true, false]) {
        try { this.ledger(structuredClone(before), facts, now).collected(id, paid); }
        catch (err) {
          this.o.logger.error({ err, documentId: id, orgIds: [...new Set(rows.map((c) => c.orgId))] }, 'billing engine: a document could not be settled, so its card is not asked');
          throw new DocumentStuck();
        }
      }
      const p: Payment = {
        id: `pay_${randomUUID().replaceAll('-', '')}`, kind: 'document', accountId: doc.accountId, orgIds: [...new Set(rows.map((c) => c.orgId))], documentId: id, command: null, billTo: doc.billTo,
        currency: doc.currency, lines: rows.map(lineOf), taxMinor: doc.taxMinor, totalMinor: doc.totalMinor, carriedMinor: state.accounts[doc.accountId]!.carriedMinor ?? 0, status: 'pending', stripeInvoiceId: null, createdAt: this.now(), finishedAt: null,
      };
      doc.paymentId = p.id;
      await tx.save(before, state, this.now());
      await tx.putPayment(p);
      return { p, card: state.accounts[doc.accountId]!.paymentMethod !== null };
    });
    if (!payment) return;
    if ('others' in payment) {
      for (const p of payment.others) await this.finish(p).catch((err: unknown) => { if (!(err instanceof EngineError)) throw err; });
      // Each must be settled by now, one way or the other: a round that changed nothing would go on for ever.
      for (const p of payment.others) if ((await this.o.store.payment(p.id))?.status === 'pending') throw new EngineBusy();
      return this.collectDocument(id);
    }
    // BAR-338: nothing to pay, so no card is asked and none is needed.
    if (payment.p.totalMinor === 0) await this.finishDocument(payment.p, { paid: true, stripeInvoiceId: '' });
    else if (payment.card) await this.finish(payment.p);
    else await this.finishDocument(payment.p, { paid: false });
  }

  private async customerOf(accountId: string): Promise<string> {
    const account = (await this.o.store.read({ accountIds: [accountId] })).accounts[accountId]!;
    if (account.stripeCustomerId !== null) return account.stripeCustomerId;
    const customer = await this.o.collector.customer(accountId, account.billTo);
    await this.change([], this.now(), (l) => { l.state.accounts[accountId]!.stripeCustomerId = customer; }, { accountIds: [accountId] });
    return customer;
  }

  /** The hosted page for a card. */
  async cardSession(accountId: string, uid: string, returnTo: string) {
    this.selling();
    const { currency } = await this.look({ accountIds: [accountId] }, (l) => l.forCard(accountId, uid));
    return this.o.collector.cardPage({ accountId, customer: await this.customerOf(accountId), currency, returnTo });
  }
  /** Stripe says a card page is finished. False when the page isn't the engine's. */
  async cardPageDone(sessionId: string): Promise<boolean> {
    const saved = await this.o.collector.savedCard(sessionId);
    if (!saved) return false;
    const account = (await this.o.store.read({ accountIds: [saved.accountId] })).accounts[saved.accountId];
    if (!account || account.stripeCustomerId !== saved.customer) return false;
    // Closed since the page was opened: Stripe gets its answer, and no card is kept.
    if (!this.closed) await this.saveCard(saved.accountId, saved.method);
    return true;
  }
  /** Another card, and what is unpaid is tried on it at once. */
  async saveCard(accountId: string, method: PaymentMethod): Promise<void> {
    await this.change([], this.now(), (l) => l.cardSaved(accountId, method), { accountIds: [accountId] });
    await this.collect(accountId);
  }

  async invoiceFile(id: string, uid: string): Promise<{ url: string; expiresAt: string }> {
    const doc: OwnDocument = await this.look({ documentIds: [id] }, (l) => l.forFile(id, uid));
    // Nothing to download before it is paid: a refused try leaves no document.
    if (doc.stripeInvoiceId === undefined) throw new EngineError('INVOICE_NOT_FOUND');
    return { url: await this.o.collector.invoiceFile(doc.stripeInvoiceId), expiresAt: new Date(this.now().getTime() + FILE_MINUTES * 60_000).toISOString() };
  }

  // ─── The schedule ─────────────────────────────────────────────────────────

  private behind(state: State, orgIds: readonly string[]): boolean { const today = dayOf(this.now()); return orgIds.some((id) => (state.orgs[id]?.day ?? today) < today); }
  /** The day whose work this instance has seen done for everyone. */
  private passed = '';
  /** Every organization's days up to today: the 4th's charges, ends of trials and graces. Asks no card. */
  async passDays(): Promise<void> {
    const now = this.now();
    const day = dayOf(now);
    if (this.passed === day) return;
    const stuck = new Set<string>();
    for (;;) {
      const ids = (await this.o.store.behind(day, BATCH + stuck.size)).filter((id) => !stuck.has(id));
      if (!ids.length) break;
      try { await this.change(ids, now, (l) => l.catchUp(ids)); }
      catch (err) {
        if (!(err instanceof EngineError)) throw err;
        // One business that can't pass its days never holds up the rest: each alone, and the one that fails is tried again next time.
        for (const id of ids) await this.change([id], now, (l) => l.catchUp([id])).catch((e: unknown) => {
          if (!(e instanceof EngineError)) throw e;
          stuck.add(id);
          this.o.logger.error({ err: e, orgId: id }, 'billing engine: a business could not pass its days');
        });
      }
    }
    this.passed = day;
  }

  /** Tries the card for every document whose time has come; for one account's at once. One failing document stops no other. */
  async collect(accountId?: string): Promise<{ tried: number; busy: number }> {
    if (this.closed) return { tried: 0, busy: 0 };
    const day = dayOf(this.now());
    let tried = 0, busy = 0;
    for (const d of await this.o.store.toCollect(day)) {
      const noon = startOfDay(d.issuedOn).getTime() + COLLECT_HOUR * 3_600_000;
      if (accountId === undefined && d.status === 'due' && this.now().getTime() < noon) continue;
      if (accountId !== undefined && (await this.o.store.read({ documentIds: [d.id] })).invoices[d.id]?.accountId !== accountId) continue;
      tried++;
      await this.collectDocument(d.id).catch((err: unknown) => {
        busy++;
        if (!(err instanceof EngineBusy)) this.o.logger.error({ err, documentId: d.id }, 'billing engine: a document could not be collected');
      });
    }
    return { tried, busy };
  }

  /** What Cloud Scheduler runs every few minutes. Safe to run twice at once, and to miss. */
  async job(): Promise<{ finished: number; tried: number; busy: number }> {
    const now = this.now();
    let finished = 0;
    this.passed = '';
    for (const p of await this.o.store.waitingPayments(new Date(now.getTime() - LEFT_BEHIND_MS))) {
      // Closed, no card is asked. One the operator retried is paid already, and only read (MUT-2748).
      if (this.closed && p.stripeInvoiceId === null) continue;
      await this.finish(p).then(() => { finished++; }, (err: unknown) => { if (err instanceof EngineError) finished++; });
    }
    await this.passDays();
    // A service off for not paying starts again with a new document once it is paid: a second round takes it.
    const first = await this.collect();
    const second = first.tried ? await this.collect() : { tried: 0, busy: 0 };
    await this.newsFromPlans();
    await this.o.store.prune(new Date(now.getTime() - ANSWER_DAYS * 86_400_000));
    return { finished, tried: first.tried + second.tried, busy: first.busy + second.busy };
  }
  /** A person's plan that began or ended changes what their organizations have, and nobody wrote it here. */
  private async newsFromPlans(): Promise<void> {
    for (let cursor: string | undefined; ;) {
      const ids = await this.idsAfter(cursor, BATCH);
      if (!ids.length) return;
      const now = this.now();
      const changed = await this.look({ orgIds: ids }, (l) => { const was = new Map(Object.entries(l.state.orgs).map(([id, o]) => [id, o.version])); l.notice(); return ids.filter((id) => (l.state.orgs[id]?.version ?? 0) !== (was.get(id) ?? 0)); });
      if (changed.length) await this.change(changed, now, (l) => l.notice());
      cursor = ids.at(-1);
    }
  }
  private async idsAfter(cursor: string | undefined, limit: number): Promise<string[]> {
    const [mine, theirs] = await Promise.all([this.o.store.orgIdsAfter(cursor, limit), this.o.facts.idsAfter(cursor, limit)]);
    return [...new Set([...mine, ...theirs])].sort().slice(0, limit);
  }

  // ─── Lists over every organization ────────────────────────────────────────

  /** What a person's grants cover, what of it has moved, and whether it may be. */
  async movePlan(uid: string): Promise<PersonMovePlan> {
    const person = await this.o.facts.person(uid);
    return this.look({ uid, orgIds: person?.orgIds ?? [], documents: 'all' }, (l) => l.movePlan(uid, person));
  }
  async countedLines(unit: string | undefined, month: Month) {
    const orgIds = await this.o.store.countedOrgIds();
    return this.look({ orgIds: orgIds.filter((id) => !isReviewers(id)) }, (l) => l.countedLines(unit, month));
  }
  /** The operator's list, a page at a time, by id. */
  async orgsToday(cursor?: string) {
    const items = [];
    for (let after = cursor; ;) {
      const ids = await this.idsAfter(after, BATCH);
      if (!ids.length) return { items };
      const list = (some: readonly string[]) => this.look({ orgIds: some }, (l) => l.orgsToday(some));
      const rows = await list(ids).catch(async (err: unknown) => {
        if (!(err instanceof EngineError)) throw err;
        // One that can't be read is left out and logged; the operator still sees the rest.
        const each = [];
        for (const id of ids) each.push(...await list([id]).catch((e: unknown) => { if (!(e instanceof EngineError)) throw e; this.o.logger.error({ err: e, orgId: id }, 'billing engine: a business could not be listed'); return []; }));
        return each;
      });
      for (const o of rows.filter((r) => ids.includes(r.orgId) && !isReviewers(r.orgId))) {
        if (items.length === PAGE) return { items, nextCursor: items.at(-1)!.orgId };
        items.push(o);
      }
      after = ids.at(-1);
    }
  }
}

const lineOf = (c: PaymentLine): PaymentLine =>
  ({ orgId: c.orgId, line: c.line, month: c.month, amountMinor: c.amountMinor, taxMinor: c.taxMinor, ...(c.quantity !== undefined ? { quantity: c.quantity } : {}), ...(c.minimumMinor !== undefined ? { minimumMinor: c.minimumMinor } : {}), ...(c.discount ? { discount: c.discount } : {}) });
