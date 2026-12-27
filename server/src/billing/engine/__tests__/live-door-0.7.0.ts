/**
 * MUT-2571: the client of the billing door that is live since 2026-12-26 (contract 0.7.0), a copy of
 * `services/billing/src/ports/engine.http.ts` at barmajiyat-platform 0a0d659. Only the imports differ; the errors and the port's types, from the files beside it, are here too.
 * It checks every answer of the engine, so it says what the live door still understands. Don't change it to pass a test;
 * delete it with `live-door.test.ts` once a door of contract 0.10.0 or later is live.
 */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { APPS, INTERVALS, UNITS } from '../contract/catalog.schema.js';
import type { Month } from '../contract/calendar.js';
import type { Unit } from '../contract/catalog.schema.js';
import type { AskSomeone, EditAccount, LineChoice, NewAccount } from '../contract/engine/bodies.js';
import type { AccountCharges, AccountView, Claim, CountedLine, Entitlements, Handover, Holds, Invoice, LinePreview, ManagerInvite, Page, PayerAnswer, PayerChange, PayerPreview, PayerRequestView, StatementMonths, Subscription } from '../contract/engine/types.js';

export class Unavailable extends Error {
  constructor(what: string, cause?: unknown) { super(`${what} unavailable`, { cause }); }
}
export class EngineRefused extends Error {
  constructor(readonly code: string, readonly status: number, readonly extra: Record<string, unknown> = {}) { super(code); }
}
export interface As { uid: string; token: string; key: string }
export interface Quantity { quantity: number; digest: string; through?: string }

/** What the door asks the billing engine (`engine.openapi.yaml`), as far as its routes need it. No answer throws `Unavailable`, a no throws `EngineRefused`. */
export interface EnginePort {
  entitlements(orgId: string): Promise<Entitlements>;
  /** Every organization with a line counted by `unit` that was on in `month`. */
  countedLines(unit: Unit, month: Month): Promise<CountedLine[]>;
  /** The closed month's count. The same digest again changes nothing. */
  setQuantity(orgId: string, line: string, month: Month, quantity: Quantity): Promise<void>;

  accounts(as: As): Promise<AccountView[]>;
  account(as: As, id: string): Promise<AccountView>;
  createAccount(as: As, body: NewAccount): Promise<AccountView>;
  editAccount(as: As, id: string, body: EditAccount): Promise<AccountView>;
  removeManager(as: As, id: string, uid: string): Promise<AccountView>;
  /** The same answer for any address. Whoever proves it is theirs becomes a manager at `takeUpManagerInvites`. */
  inviteManager(as: As, id: string, email: string): Promise<{ invite: ManagerInvite }>;
  withdrawManagerInvite(as: As, id: string, inviteId: string): Promise<void>;
  /** Makes the person a manager wherever their verified email was invited. The engine reads it from their token. */
  takeUpManagerInvites(as: As): Promise<void>;
  giveAccount(as: As, id: string, uid: string): Promise<AccountView>;
  /** The engine's hosted page for a card. The door never sees one. */
  cardSession(as: As, id: string, returnTo: string): Promise<{ url: string; expiresAt: string }>;

  payer(orgId: string): Promise<PayerAnswer>;
  /** `group`: the paying firm's organization, whose clients share one document. Without it the organization has its own. */
  setPayer(as: As, orgId: string, accountId: string, group?: string): Promise<PayerChange>;
  /** What `setPayer` would answer, and charge at once. Changes nothing. */
  previewPayer(as: As, orgId: string, accountId: string, group?: string): Promise<PayerPreview>;
  askPayer(as: As, orgId: string, ask: AskSomeone): Promise<{ request: { id: string; expiresAt: string } }>;
  withdraw(as: As, orgId: string, id: string): Promise<void>;
  stopPaying(as: As, orgId: string): Promise<PayerChange>;
  keepPaying(as: As, orgId: string): Promise<PayerChange>;
  payerRequests(as: As): Promise<PayerRequestView[]>;
  approve(as: As, orgId: string, id: string, accountId: string): Promise<PayerChange>;
  deny(as: As, orgId: string, id: string): Promise<void>;
  /** A client has claimed the organization. The engine refuses when the previous owner's account isn't the one that pays; how long the grace is, is its rule. */
  handover(orgId: string, claim: Claim & { claimedOn: string }): Promise<Handover>;

  subscription(orgId: string): Promise<Subscription>;
  putLine(as: As, orgId: string, line: string, choice: LineChoice): Promise<Subscription>;
  endLine(as: As, orgId: string, line: string): Promise<Subscription>;
  /** Changes nothing. `currency` is read only when nobody pays: the answer then has no VAT and no total. */
  previewLine(as: As, orgId: string, line: string, choice: LineChoice, currency?: string): Promise<LinePreview>;
  /** Only documents of accounts the person is on. */
  orgInvoices(as: As, orgId: string, cursor?: string): Promise<Page<Invoice>>;
  accountInvoices(as: As, id: string, cursor?: string): Promise<Page<Invoice>>;
  /** Everything the account was charged in `month`, one charge for each organization and line. */
  accountCharges(as: As, id: string, month: Month): Promise<AccountCharges>;
  /** The months the account has a statement for, newest first. */
  statementMonths(as: As, id: string): Promise<StatementMonths>;
  invoiceFile(as: As, id: string): Promise<{ url: string; expiresAt: string }>;
  /** The accounts a person owns that pay for something live. */
  holds(uid: string): Promise<Holds>;
}

const source = z.union([z.object({ type: z.literal('person-plan'), plan: z.string() }), z.object({ type: z.literal('line'), line: z.string() }), z.object({ type: z.literal('grant') })]);
const entitlements = z.object({
  orgId: z.string(),
  version: z.int().min(0),
  items: z.array(z.object({ key: z.string().min(1), on: z.boolean(), limits: z.record(z.string(), z.number()), sources: z.array(source) })),
  nextChangeAt: z.string().optional(),
});
const day = z.iso.date();
const countedPage = z.object({ items: z.array(z.object({ orgId: z.string().min(1), line: z.string().min(1), from: day, to: day, through: day.optional() })), nextCursor: z.string().optional() });
/** The engine leaves an absent field out, which zod's optional types can't say; anything the contract lacks is dropped. */
const shape = <T>(schema: z.ZodType): z.ZodType<T> => schema as unknown as z.ZodType<T>;
const str = z.string(), minor = z.int().min(0), currency = z.string().regex(/^[A-Z]{3}$/);
/** An amount before VAT, the VAT, and their sum, which the engine adds. */
const money = { amountMinor: minor, taxMinor: minor, totalMinor: minor };
const starts = z.array(z.object({ line: str, from: day }));
const lastRequest = z.object({ status: z.enum(['denied', 'expired']), on: day }).optional();
const nextPayer = z.object({ accountId: str, name: str, from: day, lines: starts }).optional();
const invite = z.object({ id: str.min(1), email: str, expiresOn: day });
const accountView = shape<AccountView>(z.object({
  id: str.min(1), name: str, currency, ownerUid: str.min(1), managers: z.array(str), role: z.enum(['owner', 'manager']), invites: z.array(invite).optional(),
  billTo: z.object({ legalName: str, taxNumber: str.optional(), email: str, address: z.object({ country: str, line1: str.optional(), city: str.optional(), postalCode: str.optional() }) }),
  paymentMethod: z.object({ brand: str, last4: str.regex(/^\d{4}$/), expMonth: z.int(), expYear: z.int() }).nullable(),
  paysFor: z.array(z.object({ orgId: str, from: day, to: day.optional(), live: z.boolean(), status: z.enum(['paying', 'until', 'failed']), canStopOn: day.optional() })),
  unpaid: z.object({ currency, since: day, ...money }).optional(),
}));
const wanted = z.object({ line: str, plan: str.optional(), interval: z.enum(INTERVALS).optional() });
const payerChange = shape<PayerChange>(z.object({ effectiveFrom: day, lines: starts.optional() }));
const payerPreview = shape<PayerPreview>(z.object({ effectiveFrom: day, lines: starts, now: z.object({ currency, ...money }).optional() }));
const payerAnswer = shape<PayerAnswer>(z.object({
  payer: z.object({ accountId: str, name: str, from: day, endsOn: day.optional(), group: str.optional() }).optional(),
  nextPayer,
  handover: z.object({ claimedOn: day, graceEndsOn: day }).optional(),
  request: z.object({ id: str, expiresAt: str, lines: z.array(wanted) }).optional(),
  lastRequest,
}));
const payerRequests = shape<PayerRequestView[]>(z.array(z.object({
  id: str, orgId: str, askedBy: str.min(1), expiresAt: str,
  lines: z.array(z.object({ line: str, plan: str.optional(), kind: z.enum(['flat', 'per_unit']), quantity: z.int().optional() })),
  first: z.array(z.object({ accountId: str, currency, ...money })),
})));
const asked = z.object({ request: z.object({ id: str, expiresAt: str }) });
const invited = z.object({ invite });
const link = z.object({ url: z.url({ protocol: /^https$/ }), expiresAt: str });
const holds: z.ZodType<Holds> = z.object({ accounts: z.array(z.object({ id: str, paysFor: z.int().min(1) })) });
const subscription = shape<Subscription>(z.object({
  orgId: str, status: z.enum(['none', 'trialing', 'active', 'past_due', 'paused', 'ended']), reason: z.literal('handover').optional(),
  payer: z.object({ accountId: str, name: str, endsOn: day.optional(), group: str.optional() }).optional(),
  nextPayer,
  graceEndsOn: day.optional(), readOnlyFrom: day.optional(),
  unpaid: z.object({ currency, since: day, ...money }).optional(),
  lines: z.array(z.object({
    line: str, app: z.enum(APPS), plan: str.optional(), kind: z.enum(['flat', 'per_unit']), unit: z.enum(UNITS).optional(), interval: z.enum(INTERVALS),
    status: z.enum(['trialing', 'active', 'scheduled']), since: day, trialEndsOn: day.optional(), endsAt: day.optional(), canEndOn: day.optional(), quantity: z.int().optional(), ...money, currency, later: z.object({ on: day, ...money }).optional(),
  })),
  covered: z.array(z.object({ app: z.enum(APPS), plan: str, coveredBy: z.literal('person-plan') })),
  nextCharge: z.object({ on: day, currency, countedLines: z.boolean(), ...money }).optional(),
  request: z.object({ id: str, expiresAt: str, lines: z.array(wanted) }).optional(),
  lastRequest,
}));
/** With nobody paying there is no VAT and no total. */
const price = { amountMinor: minor, taxMinor: minor.optional(), totalMinor: minor.optional() };
const linePreview = shape<LinePreview>(z.object({ currency, chargedOn: day, ...price, nextFull: z.object({ on: day, ...price }), later: z.object({ on: day, ...price }).optional() }));
const invoicePage = shape<Page<Invoice>>(z.object({
  items: z.array(z.object({
    id: str.min(1), accountId: str, group: str.optional(), period: str, issuedOn: day, currency, ...money,
    status: z.enum(['paid', 'open', 'void']), issuer: z.enum(['stripe', 'mtb3a']),
    lines: z.array(z.object({ orgId: str, line: str, month: str, quantity: z.int().optional(), ...money })),
  })),
  nextCursor: str.optional(),
}));
const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
const accountCharges = shape<AccountCharges>(z.object({
  currency, ...money,
  items: z.array(z.object({
    orgId: str.min(1), group: str.optional(), line: str.min(1), month, accountId: str, currency, ...money,
    quantity: z.int().min(1).optional(), unitMinor: minor.optional(), from: day.optional(), to: day.optional(), through: day.optional(),
    status: z.enum(['paid', 'open']), invoiceId: str.min(1),
  })),
  final: z.boolean(), ended: z.array(z.object({ orgId: str.min(1), on: day })),
}));
const statementMonths: z.ZodType<StatementMonths> = z.object({ items: z.array(z.object({ month, final: z.boolean() })) });
const handover: z.ZodType<Handover> = z.object({ payerEndsOn: day, graceEndsOn: day });
const refusal = z.object({ error: z.looseObject({ code: z.string().regex(/^[A-Z][A-Z0-9_]*$/) }) });
const MAX_PAGES = 1000;
const READ_MS = 3_000;
/** A person's write may ask their card: several calls to Stripe, one after another. */
const CARD_MS = 25_000;

export interface HttpEngineOptions { baseUrl: string; token: string; fetch?: typeof fetch; timeoutMs?: number }
interface Ask { method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; body?: unknown; /** Every write has one: the same key and request get the first answer again. */ key?: string; as?: As }

/** Anything but a well-formed answer or refusal throws `Unavailable`; the reason never carries the answer's text. */
export function liveDoor(opts: HttpEngineOptions): EnginePort {
  const f = opts.fetch ?? fetch;
  const base = `${opts.baseUrl.replace(/\/$/, '')}/engine/v1`;
  const id = encodeURIComponent;
  const ask = async <T>(path: string, schema: z.ZodType<T>, a: Ask = {}): Promise<T> => {
    const r = await f(`${base}${path}`, {
      method: a.method ?? 'GET',
      headers: { 'x-service-key': opts.token, ...(a.as ? { authorization: `Bearer ${a.as.token}` } : {}), ...(a.key ? { 'idempotency-key': a.key } : {}), ...(a.body !== undefined ? { 'content-type': 'application/json' } : {}) },
      ...(a.body !== undefined ? { body: JSON.stringify(a.body) } : {}),
      redirect: 'error', signal: AbortSignal.timeout(opts.timeoutMs ?? (a.as && a.method && a.method !== 'GET' ? CARD_MS : READ_MS)),
    }).catch((e: unknown) => { throw new Unavailable('engine', e); });
    const json: unknown = await r.json().catch(() => null);
    // 401 is the door's own key being wrong, 429 and 5xx no answer: only a no about the request itself is a refusal.
    if ([400, 403, 404, 409].includes(r.status)) {
      const no = refusal.safeParse(json);
      if (no.success && no.data.error.code !== 'NOT_FOUND') { const { code, ...extra } = no.data.error; throw new EngineRefused(code, r.status, extra); }
    }
    if (![200, 201, 202].includes(r.status)) throw new Unavailable('engine', new Error(`engine answered ${r.status}`));
    const body = schema.safeParse(json);
    if (!body.success) throw new Unavailable('engine', new Error('engine answered another shape'));
    return body.data;
  };
  const read = <T>(as: As, path: string, schema: z.ZodType<T>) => ask(path, schema, { as });
  const write = <T>(as: As, method: Ask['method'] & string, path: string, schema: z.ZodType<T>, body: unknown = {}) => ask(path, schema, { as, key: as.key, method, body });
  const after = (cursor?: string) => (cursor === undefined ? '' : `?cursor=${id(cursor)}`);
  const done = z.unknown();
  return {
    async entitlements(orgId) {
      const { nextChangeAt, ...e } = await ask(`/orgs/${id(orgId)}/entitlements`, entitlements);
      if (e.orgId !== orgId) throw new Unavailable('engine', new Error('engine answered for another organization'));
      return { ...e, ...(nextChangeAt ? { nextChangeAt } : {}) };
    },
    async countedLines(unit, month) {
      const all: CountedLine[] = [];
      let cursor: string | undefined;
      for (let i = 0; i < MAX_PAGES; i++) {
        const page = await ask(`/lines?unit=${unit}&month=${month}${cursor ? `&cursor=${id(cursor)}` : ''}`, countedPage);
        all.push(...page.items.map(({ through, ...l }) => ({ ...l, ...(through ? { through } : {}) })));
        cursor = page.nextCursor;
        if (!cursor) return all;
      }
      throw new Unavailable('engine', new Error('engine lists lines without end'));
    },
    async setQuantity(orgId, line, month, quantity) {
      await ask(`/orgs/${id(orgId)}/lines/${id(line)}/quantity/${month}`, z.object({ quantity: z.literal(quantity.quantity) }), { method: 'PUT', body: quantity, key: `quantity:${orgId}:${line}:${month}:${quantity.digest}` });
    },

    accounts: (as) => read(as, `/people/${id(as.uid)}/accounts`, z.array(accountView)),
    account: (as, a) => read(as, `/accounts/${id(a)}`, accountView),
    createAccount: (as, body) => write(as, 'POST', '/accounts', accountView, body),
    editAccount: (as, a, body) => write(as, 'PATCH', `/accounts/${id(a)}`, accountView, body),
    removeManager: (as, a, uid) => write(as, 'DELETE', `/accounts/${id(a)}/managers/${id(uid)}`, accountView),
    inviteManager: (as, a, email) => write(as, 'PUT', `/accounts/${id(a)}/managers`, invited, { email }),
    withdrawManagerInvite: async (as, a, i) => { await write(as, 'DELETE', `/accounts/${id(a)}/managers/invites/${id(i)}`, done); },
    // Its own key: it runs inside a read, whose key is the person's and may come twice.
    takeUpManagerInvites: async (as) => { await write({ ...as, key: randomUUID() }, 'POST', `/people/${id(as.uid)}/manager-invites/take-up`, done); },
    giveAccount: (as, a, uid) => write(as, 'POST', `/accounts/${id(a)}/owner`, accountView, { uid }),
    cardSession: (as, a, returnTo) => write(as, 'POST', `/accounts/${id(a)}/payment-method/session`, link, { returnTo }),

    payer: (orgId) => ask(`/orgs/${id(orgId)}/payer`, payerAnswer),
    setPayer: (as, orgId, accountId, group) => write(as, 'PUT', `/orgs/${id(orgId)}/payer`, payerChange, { accountId, ...(group !== undefined ? { group } : {}) }),
    previewPayer: (as, orgId, accountId, group) => write(as, 'POST', `/orgs/${id(orgId)}/payer/preview`, payerPreview, { accountId, ...(group !== undefined ? { group } : {}) }),
    askPayer: (as, orgId, body) => write(as, 'PUT', `/orgs/${id(orgId)}/payer`, asked, body),
    withdraw: async (as, orgId, r) => { await write(as, 'DELETE', `/orgs/${id(orgId)}/payer/requests/${id(r)}`, done); },
    stopPaying: (as, orgId) => write(as, 'DELETE', `/orgs/${id(orgId)}/payer`, payerChange),
    keepPaying: (as, orgId) => write(as, 'PUT', `/orgs/${id(orgId)}/payer/keep`, payerChange),
    payerRequests: (as) => read(as, `/people/${id(as.uid)}/payer-requests`, payerRequests),
    approve: (as, orgId, r, accountId) => write(as, 'POST', `/orgs/${id(orgId)}/payer/requests/${id(r)}/approve`, payerChange, { accountId }),
    deny: async (as, orgId, r) => { await write(as, 'POST', `/orgs/${id(orgId)}/payer/requests/${id(r)}/deny`, done); },
    // One claim is one write, however often the app asks.
    handover: (orgId, claim) => ask(`/orgs/${id(orgId)}/payer/handover`, handover, { method: 'POST', body: claim, key: `handover:${orgId}:${claim.previousOwner}:${claim.claimedOn}` }),

    subscription: (orgId) => ask(`/orgs/${id(orgId)}/subscription`, subscription),
    putLine: (as, orgId, line, choice) => write(as, 'PUT', `/orgs/${id(orgId)}/lines/${id(line)}`, subscription, choice),
    endLine: (as, orgId, line) => write(as, 'DELETE', `/orgs/${id(orgId)}/lines/${id(line)}`, subscription),
    previewLine: (as, orgId, line, choice, currency) => write(as, 'POST', `/orgs/${id(orgId)}/lines/${id(line)}/preview`, linePreview, { ...choice, ...(currency !== undefined ? { currency } : {}) }),
    orgInvoices: (as, orgId, cursor) => read(as, `/orgs/${id(orgId)}/invoices${after(cursor)}`, invoicePage),
    accountInvoices: (as, a, cursor) => read(as, `/accounts/${id(a)}/invoices${after(cursor)}`, invoicePage),
    accountCharges: (as, a, m) => read(as, `/accounts/${id(a)}/charges?month=${m}`, accountCharges),
    statementMonths: (as, a) => read(as, `/accounts/${id(a)}/statements`, statementMonths),
    invoiceFile: (as, i) => read(as, `/invoices/${id(i)}/file`, link),
    holds: (uid) => ask(`/people/${id(uid)}/holds`, holds),
  };
}
